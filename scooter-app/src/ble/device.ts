import { PermissionsAndroid, Platform } from 'react-native';
import { BleManager, State, type Subscription } from 'react-native-ble-plx';
import { toHex } from '../core/protocol';
import { fromBase64, toBase64 } from './base64';
import type { Link, Scanner, Transport } from './types';

const uuid = (short: string) => `0000${short}-0000-1000-8000-00805f9b34fb`;
const CHANNELS = [
  { service: uuid('fee0'), characteristic: uuid('fee2') },
  { service: uuid('fff0'), characteristic: uuid('fff1') },
];
const OTHER_FAMILY = uuid('f1f0');
const NAME = /^(e-s|vc[_-]|sn|va-|zl|maxshot)/i;

let instance: BleManager | null = null;
// Created on first use so the iOS permission prompt appears in context, not at launch.
const manager = () => (instance ??= new BleManager());

const BLOCKED: Partial<Record<State, string>> = {
  [State.PoweredOff]: 'Bluetooth is off. Turn it on and try again.',
  [State.Unauthorized]: 'Bluetooth access is off for this app. Allow it in your phone settings.',
  [State.Unsupported]: 'This device does not support Bluetooth Low Energy.',
};

async function ready(): Promise<void> {
  if (Platform.OS === 'android') {
    const P = PermissionsAndroid.PERMISSIONS;
    const wanted = Number(Platform.Version) >= 31 ? [P.BLUETOOTH_SCAN, P.BLUETOOTH_CONNECT] : [P.ACCESS_FINE_LOCATION];
    const result = await PermissionsAndroid.requestMultiple(wanted);
    if (wanted.some((p) => result[p] !== PermissionsAndroid.RESULTS.GRANTED)) throw new Error('Bluetooth permission is needed to find your scooter.');
  }
  await new Promise<void>((resolve, reject) => {
    let sub: Subscription | undefined;
    let done = false;
    const finish = (error?: string) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sub?.remove();
      if (error) reject(new Error(error));
      else resolve();
    };
    // Long enough for someone to read and answer the iOS permission prompt.
    const timer = setTimeout(() => finish('Bluetooth did not become ready. Try again.'), 30000);
    sub = manager().onStateChange((s) => {
      if (s === State.PoweredOn) finish();
      else if (BLOCKED[s]) finish(BLOCKED[s]);
    }, true);
    if (done) sub.remove();
  });
}

const text = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const scanner: Scanner = {
  scan(onFound, onError) {
    let stopped = false;
    ready()
      .then(() => {
        if (stopped) return undefined;
        return manager().startDeviceScan(null, { allowDuplicates: false }, (error, d) => {
          if (stopped) return;
          if (error) return onError(error.message);
          const name = d?.localName ?? d?.name;
          if (!d || !name) return;
          const services = d.serviceUUIDs?.map((s) => s.toLowerCase()) ?? [];
          onFound({ id: d.id, name, rssi: d.rssi, likely: NAME.test(name) || CHANNELS.some((c) => services.includes(c.service)) });
        });
      })
      .catch((e) => !stopped && onError(text(e)));
    return () => {
      stopped = true;
      instance?.stopDeviceScan().catch(() => {});
    };
  },
};

export const bleTransport: Transport = {
  async open(id, events): Promise<Link> {
    await ready();
    const m = manager();
    await m.connectToDevice(id, { timeout: 12000 });
    const subs: Subscription[] = [];
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      subs.forEach((s) => s.remove());
      m.cancelDeviceConnection(id).catch(() => {});
    };
    const lost = (reason: string) => {
      if (closed) return;
      close();
      events.onClosed(reason);
    };
    try {
      subs.push(m.onDeviceDisconnected(id, () => lost('The scooter disconnected.')));
      await m.discoverAllServicesAndCharacteristicsForDevice(id);
      const services = (await m.servicesForDevice(id)).map((s) => s.uuid.toLowerCase());
      events.onLog(`services: ${services.map((s) => (s.endsWith('-0000-1000-8000-00805f9b34fb') ? s.slice(4, 8) : s)).join(', ')}`);
      const channel = CHANNELS.find((c) => services.includes(c.service));
      if (!channel) {
        throw new Error(
          services.includes(OTHER_FAMILY)
            ? 'This scooter uses a related system (F1F0) that is not supported yet.'
            : 'This does not look like a supported scooter.',
        );
      }
      const characteristic = (await m.characteristicsForDevice(id, channel.service)).find((c) => c.uuid.toLowerCase() === channel.characteristic);
      if (!characteristic?.isNotifiable && !characteristic?.isIndicatable) throw new Error('This scooter does not share live readings.');
      if (closed) throw new Error('The scooter disconnected.');
      subs.push(
        m.monitorCharacteristicForDevice(id, channel.service, channel.characteristic, (error, c) => {
          if (error) return lost('The connection was lost.');
          if (c?.value) events.onData(fromBase64(c.value));
        }),
      );
      return {
        close,
        async write(bytes) {
          if (closed) throw new Error('The scooter disconnected.');
          events.onLog(`sent ${toHex(bytes)}`);
          const data = toBase64(bytes);
          if (characteristic.isWritableWithResponse) await m.writeCharacteristicWithResponseForDevice(id, channel.service, channel.characteristic, data);
          else await m.writeCharacteristicWithoutResponseForDevice(id, channel.service, channel.characteristic, data);
        },
      };
    } catch (e) {
      close();
      throw e;
    }
  },
};
