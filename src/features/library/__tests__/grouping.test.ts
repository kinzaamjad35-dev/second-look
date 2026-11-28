import fc from 'fast-check';

import { DEMO_SHOTS } from '../demoShots';
import { dateBucket, groupShots, hasAnyCategory, toListItems, UNSORTED_KEY } from '../grouping';
import type { Shot } from '../types';

const NOW = new Date('2026-11-28T12:00:00');

const mk = (id: string, takenAt: string, category?: Shot['category']): Shot => ({
  ...DEMO_SHOTS[0],
  id,
  takenAt,
  category,
});

describe('groupShots', () => {
  it('groups by category in a fixed order, unsorted last, newest first', () => {
    const shots = [
      mk('a', '2026-11-01T10:00:00', 'event'),
      mk('b', '2026-11-02T10:00:00', 'deal'),
      mk('c', '2026-11-03T10:00:00'),
      mk('d', '2026-11-04T10:00:00', 'deal'),
    ];
    const sections = groupShots(shots, 'category', NOW);
    expect(sections.map((s) => s.key)).toEqual(['deal', 'event', UNSORTED_KEY]);
    expect(sections[0].shots.map((s) => s.id)).toEqual(['d', 'b']);
  });

  it('groups by date buckets', () => {
    const shots = [
      mk('today', '2026-11-28T08:00:00'),
      mk('week', '2026-11-24T08:00:00'),
      mk('month', '2026-11-05T08:00:00'),
      mk('old', '2026-01-05T08:00:00'),
    ];
    expect(groupShots(shots, 'date', NOW).map((s) => [s.title, s.shots[0].id])).toEqual([
      ['Today', 'today'],
      ['This week', 'week'],
      ['This month', 'month'],
      ['Earlier', 'old'],
    ]);
  });

  it('never loses or duplicates a shot, in either mode', () => {
    const shotArb = fc.record({
      id: fc.uuid(),
      t: fc.integer({ min: 1_600_000_000_000, max: 1_800_000_000_000 }),
      c: fc.option(fc.constantFrom('deal', 'event', 'place', 'recipe', 'receipt', 'note', 'junk'), {
        nil: undefined,
      }),
    });
    fc.assert(
      fc.property(
        fc.array(shotArb, { maxLength: 30 }),
        fc.constantFrom('category', 'date'),
        (xs, mode) => {
          const shots = xs.map((x) =>
            mk(x.id, new Date(x.t).toISOString(), x.c as Shot['category'])
          );
          const sections = groupShots(shots, mode as 'category' | 'date', NOW);
          const ids = sections.flatMap((s) => s.shots.map((x) => x.id)).sort();
          expect(ids).toEqual(shots.map((s) => s.id).sort());
          expect(sections.every((s) => s.shots.length > 0)).toBe(true);
        }
      )
    );
  });

  it('handles empty input and bad dates', () => {
    expect(groupShots([], 'category', NOW)).toEqual([]);
    expect(dateBucket('not a date', NOW)).toBe('earlier');
  });

  it('hasAnyCategory', () => {
    expect(hasAnyCategory([mk('a', '2026-11-01T10:00:00')])).toBe(false);
    expect(hasAnyCategory([mk('a', '2026-11-01T10:00:00', 'note')])).toBe(true);
  });
});

describe('toListItems', () => {
  it('emits a header then rows of at most N shots', () => {
    const shots = ['a', 'b', 'c'].map((id, i) => mk(id, `2026-11-0${i + 1}T10:00:00`, 'deal'));
    const items = toListItems(groupShots(shots, 'category', NOW), 2);
    expect(items.map((i) => i.type)).toEqual(['header', 'row', 'row']);
    const rows = items.filter((i) => i.type === 'row');
    expect(rows.map((r) => (r.type === 'row' ? r.shots.length : 0))).toEqual([2, 1]);
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
  });
});
