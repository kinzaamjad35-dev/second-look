/**
 * Property tests for search (FR-5).
 * **Validates: Requirements FR-5**
 */
import fc from 'fast-check';
import { normalizeRanges, searchShots, splitHighlights, type Range } from '../index';

const shotArb = fc.record({
  id: fc.string({ minLength: 1, maxLength: 8 }),
  takenAt: fc.constant('2025-01-01T00:00:00.000Z'),
  title: fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
  reason: fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
  prices: fc.constant([] as Array<{ amount: number; currency: string }>),
  urls: fc.array(fc.string({ maxLength: 30 }), { maxLength: 2 }),
  ocrText: fc.option(fc.string({ unit: 'binary', maxLength: 300 }), { nil: undefined }),
});

describe('search properties', () => {
  it('never throws on arbitrary strings, and highlight ranges are in bounds and disjoint', () => {
    fc.assert(
      fc.property(
        fc.array(shotArb, { maxLength: 10 }),
        fc.string({ unit: 'binary', maxLength: 40 }),
        (shots, query) => {
          const hits = searchShots(shots, query);
          for (const h of hits) {
            for (const m of h.matches) {
              let prevEnd = 0;
              for (const r of m.ranges) {
                expect(r.start).toBeGreaterThanOrEqual(prevEnd);
                expect(r.end).toBeGreaterThan(r.start);
                expect(r.end).toBeLessThanOrEqual(m.text.length);
                prevEnd = r.end;
              }
            }
          }
          for (let i = 1; i < hits.length; i++) {
            expect(hits[i - 1].score).toBeGreaterThanOrEqual(hits[i].score);
          }
        }
      )
    );
  });

  it('a word from a shot title always finds that shot', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z]{3,10}$/), (word) => {
        const shot = {
          id: 'a',
          takenAt: '2025-01-01T00:00:00.000Z',
          title: `hello ${word} there`,
          prices: [],
          urls: [],
        };
        expect(searchShots([shot], word).map((h) => h.shot.id)).toEqual(['a']);
      })
    );
  });

  it('normalizeRanges / splitHighlights reassemble the original text', () => {
    const rangeArb = fc.record({
      start: fc.integer({ min: -5, max: 60 }),
      end: fc.integer({ min: -5, max: 60 }),
    });
    fc.assert(
      fc.property(
        fc.string({ maxLength: 50 }),
        fc.array(rangeArb, { maxLength: 6 }),
        (text, rs) => {
          const norm: Range[] = normalizeRanges(rs, text.length);
          for (let i = 0; i < norm.length; i++) {
            expect(norm[i].start).toBeGreaterThanOrEqual(0);
            expect(norm[i].end).toBeLessThanOrEqual(text.length);
            if (i > 0) expect(norm[i].start).toBeGreaterThan(norm[i - 1].end);
          }
          expect(
            splitHighlights(text, rs)
              .map((p) => p.text)
              .join('')
          ).toBe(text);
        }
      )
    );
  });
});
