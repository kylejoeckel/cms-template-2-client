import { CMD, encodeReply } from '../core/protocol';
import type { Transport } from './types';

/** A pretend scooter that speaks the real wire format, for trying the app (and app review) without hardware. */
export const demoTransport: Transport = {
  async open(id, events) {
    await new Promise((r) => setTimeout(r, 500));
    let locked = false;
    let tick = 0;
    const battery = id.endsWith('2') ? 46 : 87;
    const send = () => {
      tick += 1;
      // Rolls briefly, then stands still.
      const speed = !locked && tick <= 8 ? 640 + tick * 12 : 0;
      const volts = 3984;
      events.onData(encodeReply(CMD.battery, [volts >> 8, volts & 255, 0, 0, speed >> 8, speed & 255, battery, 24, 0, 0, 0, 0]));
      events.onData(encodeReply(CMD.status, [99, locked ? 2 : 1, 0, 0, 0, 16, 3, 100, 0, 0]));
    };
    events.onLog('demo scooter connected');
    const timer = setInterval(send, 500);
    return {
      close: () => clearInterval(timer),
      async write(bytes) {
        const [command, , value] = bytes.slice(4);
        if (command === CMD.lock) locked = value === 2;
        if (command === CMD.speedLimit) setTimeout(() => events.onData(encodeReply(command, [Math.min(value, 25), 25])), 150);
      },
    };
  },
};
