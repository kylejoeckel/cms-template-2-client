/** Rules deciding when the app may change something on a scooter a child may be riding. */
export const FRESH_MS = 3000;
export const STOPPED_MS = 2000;

export interface SafetyInput {
  connected: boolean;
  /** The parent has compared our speed reading with the scooter's own display. */
  verified: boolean;
  /** Time of the latest speed reading. */
  speedAt: number | null;
  /** Start of the current unbroken run of zero readings, or null if moving. */
  zeroSince: number | null;
}

/** Tracks an unbroken run of zero-speed readings. A gap in readings restarts it. */
export function nextZeroSince(speedRaw: number, now: number, prev: Pick<SafetyInput, 'speedAt' | 'zeroSince'>): number | null {
  if (speedRaw !== 0) return null;
  const gap = prev.speedAt === null || now - prev.speedAt > FRESH_MS;
  return gap || prev.zeroSince === null ? now : prev.zeroSince;
}

/** Null when allowed, otherwise the reason to show the parent. */
export function whyNotControl(s: SafetyInput): string | null {
  if (!s.connected) return 'Connect to the scooter first.';
  if (!s.verified) return 'Check the speed reading first to turn on controls.';
  return null;
}

/** Locking and changing the limit can slow or stop the wheel, so the scooter must be standing still. */
export function whyNotWhileMoving(s: SafetyInput, now: number): string | null {
  const basic = whyNotControl(s);
  if (basic) return basic;
  if (s.speedAt === null || now - s.speedAt > FRESH_MS) return 'Waiting for a current speed reading.';
  if (s.zeroSince === null || now - s.zeroSince < STOPPED_MS) return 'The scooter must be stopped.';
  return null;
}
