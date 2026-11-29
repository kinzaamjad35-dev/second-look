/**
 * "Rising soon" selection (task 16, FR-6). Pure.
 *
 * A shot rises when it is active, not an OTP, and has an upcoming date or
 * expiry within the next `windowDays` (default 14). Soonest first. Once the
 * date passes it drops out; a shot with several dates uses its next one.
 */
import type { Shot } from '@/src/features/library/types';

export const RISING_WINDOW_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export type RisingKind = 'expires' | 'event' | 'date';

export interface RisingItem<T extends RisingShot = Shot> {
  shot: T;
  /** The upcoming moment (ISO). */
  at: string;
  kind: RisingKind;
}

export type RisingShot = Pick<Shot, 'status' | 'isOtp' | 'dates' | 'expiresAt' | 'category'>;

/** The next upcoming moment for a shot at/after `now`, or null. */
export function nextMoment(shot: RisingShot, now: Date): { at: string; kind: RisingKind } | null {
  const candidates: Array<{ at: string; kind: RisingKind }> = [];
  if (shot.expiresAt) candidates.push({ at: shot.expiresAt, kind: 'expires' });
  for (const d of shot.dates) {
    candidates.push({ at: d, kind: shot.category === 'event' ? 'event' : 'date' });
  }
  const upcoming = candidates
    .map((c) => ({ ...c, t: Date.parse(c.at) }))
    .filter((c) => Number.isFinite(c.t) && c.t >= now.getTime())
    .sort((a, b) => a.t - b.t);
  return upcoming.length > 0 ? { at: upcoming[0].at, kind: upcoming[0].kind } : null;
}

export function risingSoon<T extends RisingShot>(
  shots: T[],
  now: Date = new Date(),
  windowDays: number = RISING_WINDOW_DAYS
): Array<RisingItem<T>> {
  const limit = now.getTime() + windowDays * DAY_MS;
  const items: Array<RisingItem<T>> = [];
  for (const shot of shots) {
    if (shot.status !== 'active' || shot.isOtp) continue;
    const next = nextMoment(shot, now);
    if (next && Date.parse(next.at) <= limit) items.push({ shot, ...next });
  }
  return items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole local calendar days from `now` to `at` (0 = today, 1 = tomorrow). */
export function daysUntil(at: string, now: Date): number {
  return Math.round((startOfLocalDay(new Date(at)) - startOfLocalDay(now)) / DAY_MS);
}

/** "today" / "tomorrow" / "in 5 days" */
export function whenLabel(at: string, now: Date): string {
  const n = daysUntil(at, now);
  if (n <= 0) return 'today';
  if (n === 1) return 'tomorrow';
  return `in ${n} days`;
}

const VERB: Record<RisingKind, string> = { expires: 'Ends', event: 'Happens', date: 'On' };

/** e.g. "Ends tomorrow" */
export function riseLabel(item: { at: string; kind: RisingKind }, now: Date): string {
  return `${VERB[item.kind]} ${whenLabel(item.at, now)}`;
}
