/**
 * Thin native runners for the one-tap actions (FR-9). Injectable-free on
 * purpose: the pure selection logic lives in maps.ts / clipboard.ts / ics.ts
 * / statusChange.ts; this module only performs side effects.
 */
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';

import { getSettings, updateShotStatus } from '@/src/db';
import { syncRemindersOnce } from '@/src/features/notifications';
import type { Shot } from '@/src/features/library/types';

import { addShotToCalendar, type CalendarOutcome } from './calendar';
import { copyableText, firstUrl } from './clipboard';
import { changeShotStatus } from './statusChange';
import { mapsQuery, mapsUrl } from './maps';

/** Open any URL (Maps, link). Returns false when nothing could handle it. */
export async function openUrl(url: string): Promise<boolean> {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

export async function openInMaps(
  shot: Pick<Shot, 'place' | 'title' | 'fileName'>
): Promise<boolean> {
  return openUrl(mapsUrl(mapsQuery(shot)));
}

/** Copy the redacted OCR text (FR-9.2). Returns success. */
export async function copyText(shot: Pick<Shot, 'ocrText' | 'title' | 'fileName' | 'urls'>) {
  try {
    return await Clipboard.setStringAsync(copyableText(shot));
  } catch {
    return false;
  }
}

/** Open the first extracted URL (FR-9.3). False when the shot has none. */
export async function openLink(shot: Pick<Shot, 'urls' | 'ocrText' | 'title' | 'fileName'>) {
  const url = firstUrl(shot);
  if (!url) return false;
  return openUrl(url);
}

/** Add to calendar, alarm lead taken from the user's reminder setting. */
export async function addToCalendar(
  shot: Parameters<typeof addShotToCalendar>[0]
): Promise<CalendarOutcome> {
  let leadMinutes = 24 * 60;
  try {
    const settings = await getSettings();
    leadMinutes = Math.max(5, settings.reminderLeadHours * 60);
  } catch {
    // keep default
  }
  return addShotToCalendar(shot, leadMinutes);
}

/** Mark done / bury / reactivate, then resync notifications (FR-9.5). */
export function setShotStatus(shotId: string, status: Shot['status']): Promise<void> {
  return changeShotStatus(
    {
      saveStatus: (id, next) => updateShotStatus(id, next),
      resyncNotifications: () => syncRemindersOnce(),
    },
    shotId,
    status
  );
}
