/**
 * Property tests for mark done / bury (FR-9.5): after a shot's status becomes
 * 'done' or 'buried', the notification plan and the synced notificationIds
 * contain nothing for that shot (design.md §7: "A shot marked done/buried/
 * deleted has no pending notification id").
 */
import fc from 'fast-check';

import { planAll } from '@/src/features/notifications/plan';
import { syncNotifications, type SyncShot } from '@/src/features/notifications/sync';
import { changeShotStatus } from '../statusChange';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-06-15T09:00:00Z');

const isoArb = fc.integer({ min: -30, max: 30 }).map((d) => new Date(now.getTime() + d * DAY).toISOString());

const shotArb: fc.Arbitrary<SyncShot> = fc.record({
  id: fc.stringMatching(/^[a-z0-9]{1,8}$/),
  status: fc.constantFrom('active', 'done', 'buried'),
  isOtp: fc.boolean(),
  dates: fc.array(isoArb, { maxLength: 3 }),
  expiresAt: fc.option(isoArb, { nil: undefined }),
  category: fc.option(fc.constantFrom('deal', 'event', 'place', 'note'), { nil: undefined }),
  title: fc.option(fc.stringMatching(/^[a-z A-Z]{0,20}$/), { nil: undefined }),
  fileName: fc.stringMatching(/^[a-z0-9_]{1,12}\.png$/),
  notificationIds: fc.array(fc.stringMatching(/^reminder-[a-z0-9-]{1,20}$/), { maxLength: 2 }),
});

/** Sync with in-memory fakes; returns the notificationIds saved per shot. */
function fakeSync(shots: SyncShot[]) {
  const saved = new Map<string, string[]>();
  const scheduled: string[] = [];
  for (const s of shots) for (const id of s.notificationIds) scheduled.push(id);
  return syncNotifications(
    {
      listShots: async () => shots,
      listScheduledIds: async () => [...scheduled],
      schedule: async (n) => {
        scheduled.push(n.id);
      },
      cancel: async (id) => {
        const i = scheduled.indexOf(id);
        if (i >= 0) scheduled.splice(i, 1);
      },
      saveNotificationIds: async (id, ids) => {
        saved.set(id, ids);
      },
      now: () => now,
    },
    { enabled: true, leadHours: 24, nudgeTime: '09:00' }
  ).then(() => saved);
}

describe('done / bury clear notifications (properties)', () => {
  // **Validates: FR-9.5**
  it('no planned notification references a done or buried shot', () => {
    fc.assert(
      fc.property(fc.array(shotArb, { maxLength: 12 }), (shots) => {
        const plan = planAll(shots, { enabled: true, leadHours: 24, nudgeTime: '09:00' }, now);
        for (const p of plan) {
          if (!p.shotId) continue;
          const owner = shots.find((s) => s.id === p.shotId);
          expect(owner?.status).toBe('active');
          expect(owner?.isOtp).toBeFalsy();
        }
      })
    );
  });

  // **Validates: FR-9.5**
  it('after marking any shot done/buried, sync leaves it with zero notification ids', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(shotArb, { minLength: 1, maxLength: 8 }),
        fc.constantFrom('done', 'buried', 'active' as const).filter((s) => s !== 'active'),
        async (shots, next) => {
          const target = shots[0];
          // Give the target a stale pending id so the sync must clear it.
          const withStale = shots.map((s, i) =>
            i === 0 ? { ...s, notificationIds: [`reminder-${s.id}-stale`] } : s
          );
          const mutated = withStale.map((s) =>
            s.id === target.id ? { ...s, status: next } : s
          );
          const saved = await fakeSync(mutated);
          expect(saved.get(target.id)).toEqual([]);
        }
      )
    );
  });

  // **Validates: FR-9.5**
  it('changeShotStatus always saves the new status and then resyncs', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[a-z0-9]{1,8}$/),
        fc.constantFrom('done', 'buried', 'active' as const),
        fc.integer({ min: 0, max: 3 }),
        async (id, status, fails) => {
          const calls: string[] = [];
          await changeShotStatus(
            {
              saveStatus: async (i, s) => {
                calls.push(`save:${i}:${s}`);
                if (fails === 0) throw new Error('boom');
              },
              resyncNotifications: async () => {
                calls.push('resync');
              },
            },
            id,
            status
          ).catch(() => undefined);
          if (fails > 0) {
            expect(calls[0]).toBe(`save:${id}:${status}`);
            expect(calls[1]).toBe('resync');
          } else {
            expect(calls).toEqual([`save:${id}:${status}`]);
          }
        }
      )
    );
  });
});
