/**
 * Notification planning (task 17, FR-7). Pure: decides WHAT to schedule;
 * sync.ts / native.ts do the scheduling.
 *
 *  - One reminder per upcoming event/expiry, `leadHours` before it (default 24).
 *    If that moment has already passed but the event is still > 30 min away, it
 *    fires in 5 minutes instead (once; the id is stable so re-planning is a no-op).
 *  - A 09:00 daily nudge for each of the next 3 mornings, ONLY when that day has
 *    something to say ("2 deals end today; an event is tomorrow").
 *  - Done / buried / OTP shots never get a reminder.
 */
import type { Shot } from '@/src/features/library/types';
import { nextMoment, riseLabel, type RisingKind } from '@/src/features/rules/rising';

export const REMINDER_PREFIX = 'reminder-';
export const NUDGE_PREFIX = 'nudge-';
export const NUDGE_DAYS_AHEAD = 3;
const HOUR_MS = 60 * 60 * 1000;

export type PlanShot = Pick<
  Shot,
  'id' | 'status' | 'isOtp' | 'dates' | 'expiresAt' | 'category' | 'title' | 'fileName'
>;

export interface PlannedNotification {
  id: string;
  /** For reminders, the owning shot; absent for nudges. */
  shotId?: string;
  fireAt: Date;
  title: string;
  body: string;
}

export function reminderId(shotId: string, at: string): string {
  return `${REMINDER_PREFIX}${shotId}-${Date.parse(at)}`;
}

const REMINDER_TITLE: Record<RisingKind, string> = {
  expires: 'Ending soon',
  event: 'Coming up',
  date: 'Coming up',
};

export function planReminders(
  shots: PlanShot[],
  leadHours: number,
  now: Date
): PlannedNotification[] {
  const out: PlannedNotification[] = [];
  for (const shot of shots) {
    if (shot.status !== 'active' || shot.isOtp) continue;
    const next = nextMoment(shot, now);
    if (!next) continue;
    const at = Date.parse(next.at);
    let fire = at - leadHours * HOUR_MS;
    if (fire <= now.getTime()) {
      if (at - now.getTime() <= 30 * 60 * 1000) continue; // too late to be useful
      fire = now.getTime() + 5 * 60 * 1000;
    }
    out.push({
      id: reminderId(shot.id, next.at),
      shotId: shot.id,
      fireAt: new Date(fire),
      title: REMINDER_TITLE[next.kind],
      body: `${shot.title ?? shot.fileName}: ${riseLabel(next, new Date(fire)).toLowerCase()}.`,
    });
  }
  return out.sort((a, b) => a.fireAt.getTime() - b.fireAt.getTime());
}

const sameLocalDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * What the 09:00 nudge on the day of `at` should say, or null (stay silent).
 * Counts deals/offers ending that day and events that day or the next.
 */
export function nudgeSummary(shots: PlanShot[], at: Date): string | null {
  const tomorrow = new Date(at.getFullYear(), at.getMonth(), at.getDate() + 1);
  let endingToday = 0;
  let eventsToday = 0;
  let eventsTomorrow = 0;
  for (const s of shots) {
    if (s.status !== 'active' || s.isOtp) continue;
    if (
      s.expiresAt &&
      sameLocalDay(new Date(s.expiresAt), at) &&
      Date.parse(s.expiresAt) >= at.getTime()
    ) {
      endingToday++;
    }
    if (s.category === 'event') {
      if (s.dates.some((d) => sameLocalDay(new Date(d), at) && Date.parse(d) >= at.getTime()))
        eventsToday++;
      else if (s.dates.some((d) => sameLocalDay(new Date(d), tomorrow))) eventsTomorrow++;
    }
  }
  const parts: string[] = [];
  if (endingToday > 0) {
    parts.push(`${endingToday} ${plural(endingToday, 'item ends', 'items end')} today`);
  }
  if (eventsToday > 0) {
    parts.push(eventsToday === 1 ? 'an event is today' : `${eventsToday} events are today`);
  }
  if (eventsTomorrow > 0) {
    parts.push(
      eventsTomorrow === 1 ? 'an event is tomorrow' : `${eventsTomorrow} events are tomorrow`
    );
  }
  if (parts.length === 0) return null;
  const text = parts.join('; ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "09:00" -> {hour, minute}; falls back to 09:00 on bad input. */
export function parseNudgeTime(hhmm: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  const hour = m ? Number(m[1]) : 9;
  const minute = m ? Number(m[2]) : 0;
  return hour >= 0 && hour < 24 && minute >= 0 && minute < 60
    ? { hour, minute }
    : { hour: 9, minute: 0 };
}

export function planNudges(shots: PlanShot[], nudgeTime: string, now: Date): PlannedNotification[] {
  const { hour, minute } = parseNudgeTime(nudgeTime);
  const out: PlannedNotification[] = [];
  for (let i = 0; i < NUDGE_DAYS_AHEAD + 1; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hour, minute, 0, 0);
    if (at.getTime() <= now.getTime()) continue;
    const summary = nudgeSummary(shots, at);
    if (summary) {
      out.push({
        id: `${NUDGE_PREFIX}${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()}`,
        fireAt: at,
        title: 'Second Look',
        body: summary,
      });
    }
  }
  return out;
}

export function planAll(
  shots: PlanShot[],
  opts: { enabled: boolean; leadHours: number; nudgeTime: string },
  now: Date
): PlannedNotification[] {
  if (!opts.enabled) return [];
  return [...planReminders(shots, opts.leadHours, now), ...planNudges(shots, opts.nudgeTime, now)];
}
