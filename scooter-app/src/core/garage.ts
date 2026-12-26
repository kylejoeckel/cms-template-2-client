import type { Link, Transport } from '../ble/types';
import { CMD, decode, FrameReader, lockCommand, speedLimitCommand, toHex } from './protocol';
import { nextZeroSince, whyNotControl, whyNotWhileMoving } from './safety';

/** Where the phone was while it was in Bluetooth range, which is the best the app alone can know. */
export interface Sighting {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  at: number;
}

export interface SavedScooter {
  id: string;
  name: string;
  color: string;
  demo: boolean;
  /** Set once the parent confirms our speed matches the scooter's display. Controls stay off until then. */
  verified: boolean;
  /** Multiplier from raw speed to km/h: 0.01 or 0.1 depending on firmware. */
  speedScale: number;
  lastSeen?: Sighting;
}

export interface Live {
  status: 'off' | 'connecting' | 'connected';
  error: string | null;
  busy: string | null;
  notice: string | null;
  battery: number | null;
  volts: number | null;
  speedRaw: number | null;
  speedAt: number | null;
  zeroSince: number | null;
  /** Highest raw speed seen this connection, so the check compares a moving reading. */
  peakRaw: number;
  locked: boolean | null;
  limitKmh: number | null;
  limitCeilingKmh: number | null;
  log: string[];
}

export interface GarageState {
  loaded: boolean;
  scooters: SavedScooter[];
  live: Record<string, Live>;
}

export interface Storage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const KEY = 'garage.v1';
const LOG_LINES = 200;
const CONFIRM_MS = 5000;
const SIGHTING_MS = 60_000;
export const COLORS = ['#7C5CFC', '#F0609E', '#12A594', '#E5803A'];

export const IDLE: Live = {
  status: 'off', error: null, busy: null, notice: null, battery: null, volts: null, speedRaw: null, speedAt: null,
  zeroSince: null, peakRaw: 0, locked: null, limitKmh: null, limitCeilingKmh: null, log: [],
};

interface Session {
  sightingAt: number;
  link: Link | null;
  /** Rejects with the disconnect reason so pending commands stop waiting. */
  onEnd: Set<(reason: string) => void>;
  onReading: Set<(command: number) => void>;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Owns every saved scooter and an independent connection for each. */
export class Garage {
  private state: GarageState = { loaded: false, scooters: [], live: {} };
  private listeners = new Set<() => void>();
  private sessions = new Map<string, Session>();

  constructor(
    private storage: Storage,
    private transports: { ble: Transport; demo: Transport },
    private now: () => number = Date.now,
    private locate: () => Promise<Omit<Sighting, 'at'> | null> = async () => null,
  ) {}

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  getState = () => this.state;
  live(id: string): Live {
    return this.state.live[id] ?? IDLE;
  }

  async load() {
    if (this.state.loaded) return;
    let scooters: SavedScooter[] = [];
    try {
      const saved: unknown = JSON.parse((await this.storage.getItem(KEY)) ?? '[]');
      if (Array.isArray(saved)) scooters = saved as SavedScooter[];
    } catch {
      // Unreadable data: start empty rather than failing to open.
    }
    this.set({ loaded: true, scooters });
  }

  add(id: string, name: string, demo = false) {
    if (this.state.scooters.some((s) => s.id === id)) return;
    const used = this.state.scooters.map((s) => s.color);
    const color = COLORS.find((c) => !used.includes(c)) ?? COLORS[this.state.scooters.length % COLORS.length];
    this.save([...this.state.scooters, { id, name, color, demo, verified: false, speedScale: 0.01 }]);
  }

  update(id: string, change: Partial<Pick<SavedScooter, 'name' | 'verified' | 'speedScale'>>) {
    this.save(this.state.scooters.map((s) => (s.id === id ? { ...s, ...change } : s)));
  }

  remove(id: string) {
    this.disconnect(id);
    const { [id]: _gone, ...live } = this.state.live;
    this.set({ live });
    this.save(this.state.scooters.filter((s) => s.id !== id));
  }

  connectAll() {
    return Promise.all(this.state.scooters.map((s) => this.connect(s.id)));
  }

  async connect(id: string) {
    const scooter = this.state.scooters.find((s) => s.id === id);
    if (!scooter || this.sessions.has(id)) return;
    const session: Session = { sightingAt: 0, link: null, onEnd: new Set(), onReading: new Set() };
    this.sessions.set(id, session);
    const current = () => this.sessions.get(id) === session;
    this.patch(id, { ...IDLE, status: 'connecting', log: this.live(id).log });
    const reader = new FrameReader();
    try {
      const link = await (scooter.demo ? this.transports.demo : this.transports.ble).open(id, {
        onData: (bytes) => {
          if (!current()) return;
          this.log(id, toHex(bytes));
          for (const frame of reader.push(bytes)) this.receive(id, session, frame);
        },
        onClosed: (reason) => current() && this.end(id, reason),
        onLog: (line) => current() && this.log(id, line),
      });
      if (!current()) return link.close(); // cancelled while connecting
      session.link = link;
      this.patch(id, { status: 'connected' });
    } catch (e) {
      if (current()) this.end(id, message(e));
    }
  }

  disconnect(id: string) {
    if (this.sessions.has(id)) this.end(id, null);
  }

  async setLocked(id: string, locked: boolean) {
    await this.command(id, {
      busy: locked ? 'Locking…' : 'Unlocking…',
      // Unlocking a moving scooter is harmless, so only locking requires a stop.
      check: () => (locked ? whyNotWhileMoving(this.safety(id), this.now()) : whyNotControl(this.safety(id))),
      bytes: lockCommand(locked),
      reply: CMD.status,
      confirmed: () => this.live(id).locked === locked,
      done: () => (locked ? 'Locked.' : 'Unlocked.'),
    });
  }

  async setSpeedLimit(id: string, kmh: number) {
    await this.command(id, {
      busy: 'Setting speed limit…',
      check: () => whyNotWhileMoving(this.safety(id), this.now()),
      bytes: speedLimitCommand(kmh),
      reply: CMD.speedLimit,
      confirmed: () => true, // any reply settles it; the applied value may differ from the request
      done: () => (this.live(id).limitKmh === kmh ? 'Speed limit set.' : 'The scooter chose a different limit, shown above.'),
    });
  }

  safety(id: string) {
    const l = this.live(id);
    return {
      connected: l.status === 'connected',
      verified: this.state.scooters.find((s) => s.id === id)?.verified ?? false,
      speedAt: l.speedAt,
      zeroSince: l.zeroSince,
    };
  }

  /** Sends once and waits for the scooter itself to confirm. Never retries on its own. */
  private async command(
    id: string,
    c: { busy: string; check(): string | null; bytes: number[]; reply: number; confirmed(): boolean; done(): string },
  ) {
    if (this.live(id).busy) return;
    const session = this.sessions.get(id);
    const blocked = c.check();
    if (blocked || !session?.link) return this.patch(id, { error: blocked ?? 'Connect to the scooter first.', notice: null });
    this.patch(id, { busy: c.busy, error: null, notice: null });
    let cleanup = () => {};
    try {
      const reply = new Promise<void>((resolve, reject) => {
        const onReading = (command: number) => command === c.reply && c.confirmed() && resolve();
        const onEnd = (reason: string) => reject(new Error(reason));
        const timer = setTimeout(() => reject(new Error('The scooter did not confirm the change. Check the scooter before trying again.')), CONFIRM_MS);
        session.onReading.add(onReading);
        session.onEnd.add(onEnd);
        cleanup = () => {
          clearTimeout(timer);
          session.onReading.delete(onReading);
          session.onEnd.delete(onEnd);
        };
      });
      await Promise.all([session.link.write(c.bytes), reply]);
      if (this.sessions.get(id) === session) this.patch(id, { busy: null, notice: c.done() });
    } catch (e) {
      if (this.sessions.get(id) === session) this.patch(id, { busy: null, error: message(e) });
    } finally {
      cleanup();
    }
  }

  private receive(id: string, session: Session, frame: { command: number; payload: number[] }) {
    const r = decode(frame);
    const l = this.live(id);
    const change: Partial<Live> = {};
    if (r.volts !== undefined) change.volts = r.volts;
    if (r.batteryPercent !== undefined) change.battery = r.batteryPercent;
    if (r.locked !== undefined) change.locked = r.locked;
    if (r.limitKmh !== undefined) change.limitKmh = r.limitKmh;
    if (r.limitCeilingKmh !== undefined) change.limitCeilingKmh = r.limitCeilingKmh;
    if (r.speedRaw !== undefined) {
      const now = this.now();
      change.zeroSince = nextZeroSince(r.speedRaw, now, l);
      change.speedRaw = r.speedRaw;
      change.speedAt = now;
      change.peakRaw = Math.max(l.peakRaw, r.speedRaw);
    }
    this.patch(id, change);
    if (this.now() - session.sightingAt >= SIGHTING_MS) void this.recordSighting(id, session);
    session.onReading.forEach((f) => f(frame.command));
  }

  /** Notes the phone's position for a scooter that was in range a moment ago. */
  private async recordSighting(id: string, session: Session) {
    const at = this.now();
    session.sightingAt = at;
    const where = await this.locate().catch(() => null);
    const saved = this.state.scooters.find((s) => s.id === id);
    if (!where || !saved || (saved.lastSeen?.at ?? 0) > at) return;
    this.save(this.state.scooters.map((s) => (s.id === id ? { ...s, lastSeen: { ...where, at } } : s)));
  }

  private end(id: string, reason: string | null) {
    const session = this.sessions.get(id);
    this.sessions.delete(id);
    // Drop readings too: a stale battery or lock state would look current.
    this.patch(id, { ...IDLE, error: reason, log: this.live(id).log });
    session?.onEnd.forEach((f) => f(reason ?? 'Disconnected.'));
    session?.link?.close();
    // Switching the scooter off ends the link, so this is usually where it was parked.
    if (session?.link && reason) void this.recordSighting(id, session);
  }

  private log(id: string, line: string) {
    const time = new Date(this.now()).toISOString().slice(11, 23);
    this.patch(id, { log: [...this.live(id).log, `${time}  ${line}`].slice(-LOG_LINES) });
  }

  private patch(id: string, change: Partial<Live>) {
    this.set({ live: { ...this.state.live, [id]: { ...this.live(id), ...change } } });
  }

  private save(scooters: SavedScooter[]) {
    this.set({ scooters });
    this.storage.setItem(KEY, JSON.stringify(scooters)).catch(() => {});
  }

  private set(change: Partial<GarageState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((l) => l());
  }
}
