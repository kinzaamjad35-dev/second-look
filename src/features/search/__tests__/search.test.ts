import { DEMO_SHOTS } from '../../library/demoShots';
import {
  boundedEditDistance,
  buildSearchIndex,
  searchIndex,
  searchShots,
  splitHighlights,
} from '../index';

describe('searchShots', () => {
  it('finds by title, ranking title above OCR text', () => {
    const hits = searchShots(DEMO_SHOTS, 'festival');
    expect(hits[0].shot.title).toBe('Karachi Food Festival');
    expect(hits[0].matches.some((m) => m.field === 'title')).toBe(true);
  });

  it('supports prefix and fuzzy matching', () => {
    expect(searchShots(DEMO_SHOTS, 'festi')[0].shot.title).toBe('Karachi Food Festival');
    expect(searchShots(DEMO_SHOTS, 'festvial')[0].shot.title).toBe('Karachi Food Festival');
  });

  it('requires every term to match', () => {
    expect(searchShots(DEMO_SHOTS, 'karachi zzzzqqq')).toEqual([]);
  });

  it('matches extracted prices', () => {
    const hits = searchShots(DEMO_SHOTS, '500');
    expect(hits.some((h) => h.matches.some((m) => m.field === 'price'))).toBe(true);
  });

  it('returns nothing for empty or symbol-only queries', () => {
    expect(searchShots(DEMO_SHOTS, '')).toEqual([]);
    expect(searchShots(DEMO_SHOTS, '  !!  ')).toEqual([]);
  });

  it('handles Roman Urdu and diacritics', () => {
    const shots = [
      {
        id: 'x',
        takenAt: '2025-01-01T00:00:00.000Z',
        prices: [],
        urls: [],
        ocrText: 'Kal shaam dawat hai, Café Zouk par',
      },
    ];
    expect(searchShots(shots, 'dawat')).toHaveLength(1);
    expect(searchShots(shots, 'cafe')).toHaveLength(1);
  });

  it('searches ~1,000 shots well under a second', () => {
    const many = Array.from({ length: 1000 }, (_, i) => ({
      id: `s${i}`,
      takenAt: new Date(2025, 0, 1 + (i % 28)).toISOString(),
      prices: [],
      urls: [],
      title: `Shot ${i}`,
      ocrText: `lorem ipsum dolor sit amet ${i} consectetur adipiscing elit sed do eiusmod`.repeat(
        5
      ),
    }));
    const index = buildSearchIndex(many);
    const t = Date.now();
    searchIndex(index, 'consectetur adipisicing');
    expect(Date.now() - t).toBeLessThan(1000);
  });
});

describe('helpers', () => {
  it('splitHighlights splits text by ranges', () => {
    expect(splitHighlights('hello world', [{ start: 6, end: 11 }])).toEqual([
      { text: 'hello ', match: false },
      { text: 'world', match: true },
    ]);
  });

  it('boundedEditDistance caps at max + 1', () => {
    expect(boundedEditDistance('kitten', 'sitten', 1)).toBe(1);
    expect(boundedEditDistance('abcdef', 'uvwxyz', 2)).toBe(3);
  });
});
