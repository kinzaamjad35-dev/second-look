/**
 * expo-notifications wiring for the pure planner/sync (task 17).
 * Local notifications only: nothing is sent to a server.
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { applyShotPatch, getAllShots, getSettings, initDb } from '@/src/db';

import { syncNotifications } from './sync';

let handlerSet = false;
let inFlight: Promise<void> | null = null;

function ensureHandler() {
  if (handlerSet) return;
  handlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

/** Ask for permission the first time reminders are enabled (FR-7.1). Returns granted. */
export async function requestReminderPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  ensureHandler();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const asked = await Notifications.requestPermissionsAsync();
  return asked.granted;
}

/**
 * Reconcile scheduled notifications with the library: call after a scan, after
 * a shot is marked done/buried/deleted, and when reminder settings change.
 * Never throws.
 */
export function syncRemindersOnce(): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      ensureHandler();
      await initDb();
      const settings = await getSettings();
      const granted = (await Notifications.getPermissionsAsync()).granted;
      await syncNotifications(
        {
          listShots: getAllShots,
          listScheduledIds: async () =>
            (await Notifications.getAllScheduledNotificationsAsync()).map((n) => n.identifier),
          schedule: async (n) => {
            await Notifications.scheduleNotificationAsync({
              identifier: n.id,
              content: { title: n.title, body: n.body, data: n.shotId ? { shotId: n.shotId } : {} },
              trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.fireAt },
            });
          },
          cancel: (id) => Notifications.cancelScheduledNotificationAsync(id),
          saveNotificationIds: (shotId, ids) => applyShotPatch(shotId, { notificationIds: ids }),
        },
        {
          enabled: settings.notificationsEnabled && granted,
          leadHours: settings.reminderLeadHours,
          nudgeTime: settings.dailyNudgeTime,
        }
      );
    } catch {
      // Reminders are best-effort; never break the app.
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
