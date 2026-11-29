import fc from 'fast-check';

import {
  nudgeSummary,
  parseNudgeTime,
  planAll,
  planNudges,
  planReminders,
  type PlanShot,
} from '../plan';
import { syncNotifications, type SyncDeps, type SyncShot } from '../sync';

const NOW = new Date('2026-11-28T10:00:00');
const at = (days: number, hour = 12) => {
  const d = new Date(NOW);
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};
const mk = (id: string, over: Partial<SyncShot> = {}): SyncShot => ({
  id,
  status: 'active',
  isOtp: false,
  dates: [],
  category: 'deal',
  fileName: `${id}.png`,
  title: `Shot ${id}`,
  notificationIds: [],
  ...over,
});

describe('planReminders', () => {
  it('reminds 24h before by default and respects the lead time', () => {
    const s = mk('a', { dates: [at(3)] });
    const [p] = planReminders([s], 24, NOW);
    expect(p.fireAt.getTime()).toBe(Date.parse(at(3)) - 24 * 3600 * 1000);
    expect(planReminders([s], 48, NOW)[0].fireAt.getTime()).toBe(
      Date.parse(at(3)) - 48 * 3600 * 1000
    );
  });

  it('fires soon (once, stable id) when the lead time has already passed, skips if too late', () => {
    const soon = mk('a', { expiresAt: at(0, 15) });
    const [p] = planReminders([soon], 24, NOW);
    expect(p.fireAt.getTime()).toBe(NOW.getTime() + 5 * 60 * 1000);
    expect(planReminders([soon], 24, new Date(NOW.getTime() + 60_000))[0].id).toBe(p.id);
    expect(
      planReminders(
        [mk('b', { expiresAt: new Date(NOW.getTime() + 10 * 60000).toISOString() })],
        24,
        NOW
      )
    ).toEqual([]);
  });

  it('never plans for done, buried or OTP shots', () => {
    const when = { dates: [at(3)] };
    expect(
      planReminders(
        [
          mk('a', { ...when, status: 'done' }),
          mk('b', { ...when, status: 'buried' }),
          mk('c', { ...when, isOtp: true }),
        ],
        24,
        NOW
      )
    ).toEqual([]);
  });
});

describe('nudges', () => {
  it('says what is happening, and stays silent otherwise', () => {
    const at9 = new Date('2026-11-29T09:00:00');
    const shots: PlanShot[] = [
      mk('a', { expiresAt: at(1, 18) }),
      mk('b', { expiresAt: at(1, 20) }),
      mk('c', { category: 'event', dates: [at(2, 19)] }),
    ];
    expect(nudgeSummary(shots, at9)).toBe('2 items end today; an event is tomorrow');
    expect(nudgeSummary([], at9)).toBeNull();
    expect(nudgeSummary([mk('x', { dates: [at(20)] })], at9)).toBeNull();
  });

  it('only plans a nudge for mornings that have news', () => {
    const plan = planNudges([mk('a', { expiresAt: at(2, 18) })], '09:00', NOW);
    expect(plan).toHaveLength(1);
    expect(plan[0].fireAt.getHours()).toBe(9);
    expect(planNudges([], '09:00', NOW)).toEqual([]);
  });

  it('parses the time with a safe fallback', () => {
    expect(parseNudgeTime('07:30')).toEqual({ hour: 7, minute: 30 });
    expect(parseNudgeTime('nonsense')).toEqual({ hour: 9, minute: 0 });
    expect(parseNudgeTime('25:00')).toEqual({ hour: 9, minute: 0 });
  });

  it('planAll is empty when reminders are off', () => {
    expect(
      planAll(
        [mk('a', { dates: [at(3)] })],
        { enabled: false, leadHours: 24, nudgeTime: '09:00' },
        NOW
      )
    ).toEqual([]);
  });
});

function fakeDeps(shots: SyncShot[], initialScheduled: string[] = []) {
  const scheduled = new Set(initialScheduled);
  const stored = new Map(shots.map((s) => [s.id, s.notificationIds]));
  const deps: SyncDeps = {
    listShots: async () => shots.map((s) => ({ ...s, notificationIds: stored.get(s.id) ?? [] })),
    listScheduledIds: async () => [...scheduled, 'foreign-id'],
    schedule: async (n) => {
      scheduled.add(n.id);
    },
    cancel: async (id) => {
      scheduled.delete(id);
    },
    saveNotificationIds: async (id, ids) => {
      stored.set(id, ids);
    },
    now: () => NOW,
  };
  return { deps, scheduled, stored };
}
const OPTS = { enabled: true, leadHours: 24, nudgeTime: '09:00' };

describe('syncNotifications', () => {
  it('schedules, is idempotent, and records ids on the shot', async () => {
    const shots = [mk('a', { dates: [at(3)] })];
    const { deps, scheduled, stored } = fakeDeps(shots);
    const first = await syncNotifications(deps, OPTS);
    expect(first.scheduled).toBeGreaterThanOrEqual(1);
    expect(stored.get('a')).toHaveLength(1);
    const second = await syncNotifications(deps, OPTS);
    expect(second.scheduled).toBe(0);
    expect(second.cancelled).toBe(0);
    expect(scheduled.size).toBe(first.scheduled);
  });

  it('cancels when a shot is marked done, and when reminders are turned off', async () => {
    const shot = mk('a', { dates: [at(3)] });
    const { deps, scheduled, stored } = fakeDeps([shot]);
    await syncNotifications(deps, OPTS);
    shot.status = 'done';
    await syncNotifications(deps, OPTS);
    expect([...scheduled].filter((i) => i.startsWith('reminder-'))).toEqual([]);
    expect(stored.get('a')).toEqual([]);

    const live = mk('b', { dates: [at(3)] });
    const off = fakeDeps([live]);
    await syncNotifications(off.deps, OPTS);
    await syncNotifications(off.deps, { ...OPTS, enabled: false });
    expect(off.scheduled.size).toBe(0);
  });

  it('never touches notifications it does not own', async () => {
    const { deps } = fakeDeps([]);
    const cancelSpy = jest.spyOn(deps, 'cancel');
    await syncNotifications(deps, OPTS);
    expect(cancelSpy).not.toHaveBeenCalledWith('foreign-id');
  });

  it('property: a shot that is done/buried/OTP has no pending notification id', async () => {
    const arb = fc.array(
      fc.record({
        offset: fc.integer({ min: -3, max: 20 }),
        status: fc.constantFrom('active', 'done', 'buried'),
        isOtp: fc.boolean(),
      }),
      { maxLength: 15 }
    );
    await fc.assert(
      fc.asyncProperty(arb, async (xs) => {
        const shots = xs.map((x, i) =>
          mk(`s${i}`, {
            dates: [at(x.offset)],
            status: x.status as SyncShot['status'],
            isOtp: x.isOtp,
          })
        );
        const { deps, scheduled, stored } = fakeDeps(shots);
        await syncNotifications(deps, OPTS);
        shots.forEach((s) => {
          if (s.status !== 'active' || s.isOtp) {
            expect(stored.get(s.id)).toEqual([]);
            expect([...scheduled].some((id) => id.includes(`reminder-${s.id}-`))).toBe(false);
          }
        });
      }),
      { numRuns: 100 }
    );
  });
});
