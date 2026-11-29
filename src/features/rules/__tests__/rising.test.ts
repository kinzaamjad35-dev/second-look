import fc from 'fast-check';

import {
  daysUntil,
  nextMoment,
  riseLabel,
  risingSoon,
  whenLabel,
  type RisingShot,
} from '../rising';

const NOW = new Date('2026-11-28T09:00:00');
const day = (n: number, h = 12) => {
  const d = new Date(NOW);
  d.setDate(d.getDate() + n);
  d.setHours(h, 0, 0, 0);
  return d.toISOString();
};
const shot = (over: Partial<RisingShot> = {}): RisingShot => ({
  status: 'active',
  isOtp: false,
  dates: [],
  category: 'deal',
  ...over,
});

describe('risingSoon', () => {
  it('lists items inside 14 days, soonest first', () => {
    const a = shot({ dates: [day(10)] });
    const b = shot({ expiresAt: day(1) });
    const c = shot({ dates: [day(3)], category: 'event' });
    const out = risingSoon([a, b, c], NOW);
    expect(out.map((i) => i.shot)).toEqual([b, c, a]);
    expect(out.map((i) => i.kind)).toEqual(['expires', 'event', 'date']);
  });

  it('drops items whose date has passed or is beyond 14 days', () => {
    expect(risingSoon([shot({ dates: [day(-1)] })], NOW)).toEqual([]);
    expect(risingSoon([shot({ dates: [day(15)] })], NOW)).toEqual([]);
  });

  it('uses the next upcoming date when some have passed', () => {
    const s = shot({ dates: [day(-5), day(4)] });
    expect(nextMoment(s, NOW)?.at).toBe(day(4));
    expect(risingSoon([s], NOW)).toHaveLength(1);
  });

  it('skips OTP, done and buried shots', () => {
    const when = { dates: [day(2)] };
    expect(risingSoon([shot({ ...when, isOtp: true })], NOW)).toEqual([]);
    expect(risingSoon([shot({ ...when, status: 'done' })], NOW)).toEqual([]);
    expect(risingSoon([shot({ ...when, status: 'buried' })], NOW)).toEqual([]);
  });

  it('ignores unparseable dates', () => {
    expect(risingSoon([shot({ dates: ['nope'] })], NOW)).toEqual([]);
  });

  it('property: output is sorted, within the window, and never in the past', () => {
    const arb = fc.array(
      fc.record({
        offset: fc.integer({ min: -30, max: 30 }),
        status: fc.constantFrom('active', 'done', 'buried'),
        isOtp: fc.boolean(),
      }),
      { maxLength: 25 }
    );
    fc.assert(
      fc.property(arb, (xs) => {
        const shots = xs.map((x) =>
          shot({ dates: [day(x.offset)], status: x.status as RisingShot['status'], isOtp: x.isOtp })
        );
        const out = risingSoon(shots, NOW);
        const times = out.map((i) => Date.parse(i.at));
        expect([...times].sort((a, b) => a - b)).toEqual(times);
        expect(times.every((t) => t >= NOW.getTime() && t <= NOW.getTime() + 14 * 86400000)).toBe(
          true
        );
        expect(out.every((i) => (i.shot as RisingShot).status === 'active')).toBe(true);
      })
    );
  });
});

describe('labels', () => {
  it('describes days', () => {
    expect(daysUntil(day(0, 20), NOW)).toBe(0);
    expect(whenLabel(day(1), NOW)).toBe('tomorrow');
    expect(whenLabel(day(5), NOW)).toBe('in 5 days');
    expect(riseLabel({ at: day(0, 20), kind: 'expires' }, NOW)).toBe('Ends today');
    expect(riseLabel({ at: day(2), kind: 'event' }, NOW)).toBe('Happens in 2 days');
  });
});
