/**
 * Mark done / Bury (FR-9.5) with injectable deps.
 *
 * Status is saved first, then notifications are re-synced so the shot's
 * reminders (and the daily nudge's counts) are cancelled/updated immediately.
 */
import type { Shot } from '@/src/features/library/types';

export type ShotStatus = Shot['status'];

export interface StatusChangeDeps {
  saveStatus(shotId: string, status: ShotStatus): Promise<void>;
  /** Re-reconcile scheduled notifications after the change. */
  resyncNotifications(): Promise<void>;
}

export async function changeShotStatus(
  deps: StatusChangeDeps,
  shotId: string,
  next: ShotStatus
): Promise<void> {
  await deps.saveStatus(shotId, next);
  await deps.resyncNotifications();
}
