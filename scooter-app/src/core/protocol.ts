/**
 * Wire format used by scooters in the FEE0/FFF0 Bluetooth family.
 *
 *   phone -> scooter:  FA AF A5 | 5A | command | length | payload | checksum
 *   scooter -> phone:             5A | command | length | payload | checksum | (status byte)
 *
 * checksum = low byte of the sum from 5A through the end of the payload.
 * Everything here is pure so it can be tested without a scooter.
 */
const START = 0x5a;
const PREAMBLE = [0xfa, 0xaf, 0xa5];
const MAX_PAYLOAD = 64;

export const CMD = { battery: 0x10, status: 0x11, lock: 0x33, speedLimit: 0x3c } as const;

export interface Frame {
  command: number;
  payload: number[];
}

const sum = (bytes: number[]) => bytes.reduce((a, b) => (a + b) & 0xff, 0);

function body(command: number, payload: number[]): number[] {
  const b = [START, command, payload.length, ...payload];
  return [...b, sum(b)];
}

export const encodeCommand = (command: number, payload: number[]) => [...PREAMBLE, ...body(command, payload)];
/** What a scooter sends. Used by the demo scooter and tests. */
export const encodeReply = (command: number, payload: number[]) => [...body(command, payload), 0x00];

export const lockCommand = (locked: boolean) => encodeCommand(CMD.lock, [locked ? 2 : 1]);

export function speedLimitCommand(kmh: number): number[] {
  if (!Number.isInteger(kmh) || kmh < MIN_LIMIT_KMH || kmh > MAX_LIMIT_KMH) throw new Error('That speed limit is out of range.');
  return encodeCommand(CMD.speedLimit, [kmh]);
}
export const MIN_LIMIT_KMH = 5;
/** Never offered above this, whatever the scooter reports (99 means "unlimited" on this protocol). */
export const MAX_LIMIT_KMH = 40;

/** Reassembles frames from notifications, which Android may split into 20-byte pieces. */
export class FrameReader {
  private buf: number[] = [];

  push(chunk: ArrayLike<number>): Frame[] {
    this.buf.push(...Array.from(chunk));
    const out: Frame[] = [];
    for (;;) {
      const start = this.buf.indexOf(START);
      if (start < 0) {
        this.buf = [];
        return out;
      }
      if (start > 0) this.buf.splice(0, start);
      if (this.buf.length < 4) return out;
      const len = this.buf[2];
      if (len > MAX_PAYLOAD) {
        this.buf.shift();
        continue;
      }
      if (this.buf.length < len + 4) return out;
      if (sum(this.buf.slice(0, len + 3)) !== this.buf[len + 3]) {
        this.buf.shift(); // not a real frame start; resynchronise
        continue;
      }
      out.push({ command: this.buf[1], payload: this.buf.slice(3, len + 3) });
      this.buf.splice(0, len + 4);
    }
  }
}

export interface Reading {
  volts?: number;
  /** Unscaled. Firmware differs on whether this is tenths or hundredths of km/h. */
  speedRaw?: number;
  batteryPercent?: number;
  locked?: boolean;
  limitKmh?: number;
  limitCeilingKmh?: number;
}

/** Returns only fields whose meaning is known; unfamiliar layouts yield nothing rather than a guess. */
export function decode({ command, payload: p }: Frame): Reading {
  if (command === CMD.battery && p.length === 12 && p[6] <= 100) {
    return { volts: ((p[0] << 8) | p[1]) / 100, speedRaw: (p[4] << 8) | p[5], batteryPercent: p[6] };
  }
  if (command === CMD.status && p.length >= 10) return { locked: (p[1] & 2) !== 0 };
  if (command === CMD.speedLimit && p.length === 2) return { limitKmh: p[0], limitCeilingKmh: p[1] };
  return {};
}

export const toHex = (b: ArrayLike<number>) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ').toUpperCase();
