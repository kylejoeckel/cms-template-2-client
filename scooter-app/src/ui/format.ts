import { FRESH_MS } from '../core/safety';
import { toMph } from '../core/units';
import type { Live, SavedScooter } from '../core/garage';

export function speedText(live: Live, scooter: SavedScooter, now: number): string {
  if (live.speedRaw === null || live.speedAt === null || now - live.speedAt > FRESH_MS) return '–';
  return toMph(live.speedRaw * scooter.speedScale).toFixed(1);
}

export function statusText(live: Live): string {
  if (live.status === 'connecting') return 'Connecting…';
  if (live.status === 'off') return 'Not connected';
  if (live.locked === true) return 'Connected, locked';
  if (live.locked === false) return 'Connected, unlocked';
  return 'Connected';
}

export function ago(at: number, now: number): string {
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 1440) return `${Math.floor(min / 60)} hr ago`;
  const d = Math.floor(min / 1440);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}
