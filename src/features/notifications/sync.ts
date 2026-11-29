/**
 * Reconcile what is scheduled with what should be (task 17). Injectable.
 *
 * After every call: scheduled == plan, and every shot's notificationIds equals
 * the ids planned for it (so done/buried/deleted shots end up with none).
 */
import {
  NUDGE_PREFIX,
  REMINDER_PREFIX,
  planAll,
  type PlanShot,
  type PlannedNotification,
} from './plan';

export interface SyncShot extends PlanShot {
  notificationIds: string[];
}

export interface SyncDeps {
  listShots(): Promise<SyncShot[]>;
  /** Identifiers of everything currently scheduled by this app. */
  listScheduledIds(): Promise<string[]>;
  schedule(n: PlannedNotification): Promise<void>;
  cancel(id: string): Promise<void>;
  saveNotificationIds(shotId: string, ids: string[]): Promise<void>;
  now?(): Date;
}

export interface SyncOptions {
  enabled: boolean;
  leadHours: number;
  nudgeTime: string;
}

export interface SyncResult {
  scheduled: number;
  cancelled: number;
  kept: number;
}

const isOurs = (id: string) => id.startsWith(REMINDER_PREFIX) || id.startsWith(NUDGE_PREFIX);
const sameList = (a: string[], b: string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export async function syncNotifications(deps: SyncDeps, opts: SyncOptions): Promise<SyncResult> {
  const now = deps.now?.() ?? new Date();
  const shots = await deps.listShots();
  const plan = planAll(shots, opts, now);
  const wanted = new Map(plan.map((p) => [p.id, p]));
  const scheduledIds = (await deps.listScheduledIds()).filter(isOurs);
  const have = new Set(scheduledIds);
  const result: SyncResult = { scheduled: 0, cancelled: 0, kept: 0 };

  for (const id of have) {
    if (!wanted.has(id)) {
      await deps.cancel(id);
      result.cancelled++;
    } else result.kept++;
  }
  for (const p of plan) {
    if (!have.has(p.id)) {
      await deps.schedule(p);
      result.scheduled++;
    }
  }

  // Keep each shot's stored ids in step (done/buried/OTP shots -> []).
  const idsByShot = new Map<string, string[]>();
  for (const p of plan) {
    if (p.shotId) idsByShot.set(p.shotId, [...(idsByShot.get(p.shotId) ?? []), p.id]);
  }
  for (const shot of shots) {
    const ids = idsByShot.get(shot.id) ?? [];
    if (!sameList(shot.notificationIds, ids)) await deps.saveNotificationIds(shot.id, ids);
  }
  return result;
}
