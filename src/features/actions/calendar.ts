/**
 * Add-to-calendar (FR-9.4). Native: expo-calendar with permission and an
 * in-app alarm. Web: download an .ics with a VALARM instead.
 *
 * No OCR text is stored in the event body — only title, reason (AI one-liner)
 * and structured place — and nothing is sent anywhere.
 */
import * as Calendar from 'expo-calendar';
import { Platform } from 'react-native';

import type { Shot } from '@/src/features/library/types';
import { buildIcs, shotToIcsEvent } from './ics';

export type CalendarOutcome = 'event' | 'ics' | 'no-date' | 'denied' | 'error';

/** Request calendar access; returns granted (never true on web). */
export async function ensureCalendarPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  const status = await Calendar.requestCalendarPermissions();
  return status.granted;
}

async function pickCalendar(): Promise<Calendar.ExpoCalendar | null> {
  if (Platform.OS === 'ios') return Calendar.getDefaultCalendarSync();
  // Android has no single default calendar: use a writable primary account.
  const cals = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  return (
    cals.find((c) => c.isPrimary && c.allowsModifications !== false) ??
    cals.find((c) => c.allowsModifications !== false) ??
    cals[0] ??
    null
  );
}

function downloadIcs(ics: string, fileName: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Add a dated shot to the user's calendar.
 * - native: an event with an alarm `alarmMinutes` before the start
 * - web: an .ics download with the same VALARM lead
 */
export async function addShotToCalendar(
  shot: Pick<Shot, 'id' | 'fileName' | 'title' | 'reason' | 'dates' | 'expiresAt' | 'place'>,
  alarmMinutes = 24 * 60
): Promise<CalendarOutcome> {
  const event = shotToIcsEvent(shot, alarmMinutes);
  if (!event) return 'no-date';

  if (Platform.OS === 'web') {
    const ics = buildIcs(event);
    if (!ics) return 'error';
    downloadIcs(ics, `${event.title.replace(/[^\w.-]+/g, '_')}.ics`);
    return 'ics';
  }

  try {
    const granted = await ensureCalendarPermission();
    if (!granted) return 'denied';
    const cal = await pickCalendar();
    if (!cal) return 'error';
    const start = new Date(event.start);
    await cal.createEvent({
      title: event.title,
      startDate: start,
      endDate: new Date(start.getTime() + (event.durationMinutes ?? 60) * 60 * 1000),
      location: event.location,
      notes: event.description,
      // Alarm `leadMinutes` before the event, mirroring the .ics VALARM.
      alarms: [{ relativeOffset: -Math.max(1, Math.round(alarmMinutes)) }],
    });
    return 'event';
  } catch {
    return 'error';
  }
}
