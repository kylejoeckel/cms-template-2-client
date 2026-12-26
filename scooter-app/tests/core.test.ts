import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromBase64, toBase64 } from '../src/ble/base64';
import type { LinkEvents, Transport } from '../src/ble/types';
import { Garage } from '../src/core/garage';
import { CMD, decode, encodeReply, FrameReader, lockCommand, speedLimitCommand, toHex } from '../src/core/protocol';
import { nextZeroSince, whyNotWhileMoving } from '../src/core/safety';

const hex = (s: string) => s.split(' ').map((x) => parseInt(x, 16));
// Bytes observed on a real scooter of this family.
const STILL = hex('5A 10 0C 0F 90 00 00 00 00 64 18 00 00 00 00 91 00');
const MOVING = hex('5A 10 0C 0F 6C 01 40 01 2B 64 19 00 00 02 BB 98 00');
const STATUS = hex('5A 11 0A 63 01 00 00 00 10 03 64 00 00 50 00');
const flush = () => new Promise((r) => setImmediate(r));

test('commands match the documented bytes', () => {
  assert.equal(toHex(lockCommand(true)), 'FA AF A5 5A 33 01 02 90');
  assert.equal(toHex(lockCommand(false)), 'FA AF A5 5A 33 01 01 8F');
  assert.equal(toHex(speedLimitCommand(20)), 'FA AF A5 5A 3C 01 14 AB');
  for (const bad of [0, 4, 41, 99, 12.5, NaN]) assert.throws(() => speedLimitCommand(bad));
});

test('decodes captured frames', () => {
  const r = new FrameReader();
  assert.deepEqual(r.push(STILL).map(decode), [{ volts: 39.84, speedRaw: 0, batteryPercent: 100 }]);
  assert.equal(decode(r.push(MOVING)[0]).speedRaw, 299);
  assert.equal(decode(r.push(STATUS)[0]).locked, false);
});

test('reassembles split frames, and recovers from noise and corruption', () => {
  const r = new FrameReader();
  assert.equal(r.push(STILL.slice(0, 7)).length, 0);
  assert.equal(r.push([...STILL.slice(7), ...MOVING]).length, 2);
  const corrupt = [...STILL];
  corrupt[4] ^= 0xff;
  assert.equal(r.push([1, 2, 0x5a, 0x10, 0xff, ...corrupt, ...STATUS]).length, 1);
});

test('unknown layouts decode to nothing', () => {
  assert.deepEqual(decode({ command: CMD.battery, payload: [1, 2, 3] }), {});
  assert.deepEqual(decode({ command: 0x14, payload: Array(13).fill(1) }), {});
});

test('base64 round-trips every length', () => {
  for (let n = 0; n < 40; n++) {
    const b = Array.from({ length: n }, (_, i) => (i * 73 + 200) & 255);
    assert.deepEqual(fromBase64(toBase64(b)), b);
    assert.equal(toBase64(b), Buffer.from(b).toString('base64'));
  }
});

test('stopped means an unbroken, current run of zero readings', () => {
  const s = { connected: true, verified: true, speedAt: 10_000, zeroSince: 7_000 };
  assert.equal(whyNotWhileMoving(s, 10_000), null);
  assert.ok(whyNotWhileMoving(s, 13_001), 'stale');
  assert.ok(whyNotWhileMoving({ ...s, zeroSince: 9_000 }, 10_000), 'only just stopped');
  assert.ok(whyNotWhileMoving({ ...s, zeroSince: null }, 10_000), 'moving');
  assert.ok(whyNotWhileMoving({ ...s, verified: false }, 10_000));
  assert.equal(nextZeroSince(0, 20_000, s), 20_000, 'a gap restarts the run');
  assert.equal(nextZeroSince(0, 10_500, s), 7_000);
  assert.equal(nextZeroSince(1, 10_500, s), null);
});

function setup() {
  let now = 1_000_000;
  const links: Record<string, { events: LinkEvents; written: string[]; closed: boolean }> = {};
  const ble: Transport = {
    async open(id, events) {
      const l = (links[id] = { events, written: [] as string[], closed: false as boolean });
      return { write: async (b) => void l.written.push(toHex(b)), close: () => void (l.closed = true) };
    },
  };
  const data = new Map<string, string>();
  const storage = { getItem: async (k: string) => data.get(k) ?? null, setItem: async (k: string, v: string) => void data.set(k, v) };
  const g = new Garage(storage, { ble, demo: ble }, () => now);
  const stand = (id: string) => {
    for (let i = 0; i < 6; i++) {
      now += 500;
      links[id].events.onData(STILL);
    }
  };
  return { g, links, storage, stand };
}

test('two scooters stay independent', async () => {
  const { g, links, stand } = setup();
  await g.load();
  g.add('a', 'One');
  g.add('b', 'Two');
  await g.connectAll();
  g.update('a', { verified: true });
  g.update('b', { verified: true });
  stand('a');
  links.b.events.onData(MOVING);
  const done = g.setLocked('a', true);
  await flush();
  links.b.events.onData(encodeReply(CMD.status, [0, 2, 0, 0, 0, 0, 0, 0, 0, 0]));
  assert.equal(g.live('a').busy, 'Locking…', "the other scooter's reply must not confirm this one");
  links.a.events.onData(encodeReply(CMD.status, [0, 2, 0, 0, 0, 0, 0, 0, 0, 0]));
  await done;
  assert.equal(g.live('a').locked, true);
  assert.deepEqual(links.a.written, ['FA AF A5 5A 33 01 02 90']);
  assert.deepEqual(links.b.written, []);
  links.b.events.onClosed('gone');
  assert.equal(g.live('b').status, 'off');
  assert.equal(g.live('b').battery, null);
  assert.equal(g.live('a').status, 'connected');
});

test('nothing is ever written to an unverified or moving scooter', async () => {
  const { g, links, stand } = setup();
  await g.load();
  g.add('a', 'One');
  await g.connect('a');
  stand('a');
  await g.setLocked('a', true);
  await g.setLocked('a', false);
  await g.setSpeedLimit('a', 15);
  g.update('a', { verified: true });
  links.a.events.onData(MOVING);
  await g.setLocked('a', true);
  await g.setSpeedLimit('a', 15);
  assert.deepEqual(links.a.written, []);
  assert.equal(g.live('a').error, 'The scooter must be stopped.');
});

test("reports the scooter's applied limit, not the requested one", async () => {
  const { g, links, stand } = setup();
  await g.load();
  g.add('a', 'One');
  await g.connect('a');
  g.update('a', { verified: true });
  stand('a');
  const done = g.setSpeedLimit('a', 30);
  await flush();
  links.a.events.onData(encodeReply(CMD.speedLimit, [25, 25]));
  await done;
  assert.equal(g.live('a').limitKmh, 25);
  assert.match(g.live('a').notice ?? '', /different limit/);
});

test('disconnecting mid-command or mid-connect leaves nothing behind', async () => {
  const { g, links, stand } = setup();
  await g.load();
  g.add('a', 'One');
  const connecting = g.connect('a');
  g.disconnect('a');
  await connecting;
  assert.equal(links.a.closed, true);
  assert.equal(g.live('a').status, 'off');
  await g.connect('a');
  g.update('a', { verified: true });
  stand('a');
  const locking = g.setLocked('a', true);
  await flush();
  links.a.events.onClosed('The scooter disconnected.');
  await locking;
  assert.equal(g.live('a').busy, null);
  assert.equal(g.live('a').error, 'The scooter disconnected.');
});

test('scooters are remembered between launches', async () => {
  const { g, storage } = setup();
  await g.load();
  g.add('a', 'One');
  g.update('a', { name: 'Purple', verified: true });
  await flush();
  const again = new Garage(storage, { ble: null as never, demo: null as never });
  await again.load();
  assert.equal(again.getState().scooters[0].name, 'Purple');
  assert.equal(again.getState().scooters[0].verified, true);
});

test('remembers where a scooter was last in range, separately for each', async () => {
  const { links, storage } = setup();
  void links;
  let now = 5_000_000;
  let latitude = 1;
  let events: LinkEvents | undefined;
  const ble: Transport = { open: async (_id, e) => ((events = e), { write: async () => {}, close: () => {} }) };
  const g = new Garage(storage, { ble, demo: ble }, () => now, async () => ({ latitude, longitude: 2, accuracyM: 5 }));
  await g.load();
  g.add('a', 'One');
  g.add('b', 'Two');
  await g.connect('a');
  events!.onData(STILL);
  await flush();
  const seen = (i: number) => g.getState().scooters[i].lastSeen;
  assert.equal(seen(0)?.latitude, 1);
  latitude = 9;
  now += 10_000;
  events!.onData(STILL);
  await flush();
  assert.equal(seen(0)?.latitude, 1, 'throttled');
  events!.onClosed('switched off');
  await flush();
  assert.deepEqual(seen(0), { latitude: 9, longitude: 2, accuracyM: 5, at: now });
  assert.equal(seen(1), undefined);
});
