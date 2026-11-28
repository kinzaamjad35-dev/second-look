import fc from 'fast-check';
import { encode } from 'jpeg-js';

import {
  DUPLICATE_THRESHOLD,
  dHashFromGrey,
  dHashFromJpeg,
  findDuplicateMarks,
  greyFromRgba,
  hammingDistance,
  isNearDuplicate,
  isValidDHash,
} from '../duplicates';

const greyGrid = fc.array(fc.integer({ min: 0, max: 255 }), { minLength: 72, maxLength: 72 });
const hashArb = greyGrid.map(dHashFromGrey);

function jpegOf(grey: number[], w = 9, h = 8): Uint8Array {
  const data = new Uint8Array(w * h * 4);
  grey.forEach((g, i) => {
    data[i * 4] = g;
    data[i * 4 + 1] = g;
    data[i * 4 + 2] = g;
    data[i * 4 + 3] = 255;
  });
  return new Uint8Array(encode({ width: w, height: h, data }, 100).data);
}

describe('dHashFromGrey', () => {
  it('always yields a 16-char lowercase hex string', () => {
    fc.assert(fc.property(greyGrid, (g) => isValidDHash(dHashFromGrey(g))));
  });

  it('is deterministic', () => {
    fc.assert(fc.property(greyGrid, (g) => dHashFromGrey(g) === dHashFromGrey([...g])));
  });

  it('ignores a uniform brightness shift', () => {
    fc.assert(
      fc.property(greyGrid, fc.integer({ min: 0, max: 50 }), (g, shift) => {
        const dim = g.map((v) => Math.min(255, v) / 2);
        const bright = dim.map((v) => v + shift);
        return dHashFromGrey(dim) === dHashFromGrey(bright);
      })
    );
  });

  it('rejects the wrong grid size', () => {
    expect(() => dHashFromGrey([1, 2, 3])).toThrow();
  });

  it('known values: flat image is all zeros, left-to-right gradient is all ones', () => {
    expect(dHashFromGrey(new Array(72).fill(100))).toBe('0000000000000000');
    const gradient = Array.from({ length: 72 }, (_, i) => (i % 9) * 10);
    expect(dHashFromGrey(gradient)).toBe('ffffffffffffffff');
  });
});

describe('dHashFromJpeg', () => {
  it('matches the hash of the same greyscale grid', () => {
    const gradient = Array.from({ length: 72 }, (_, i) => (i % 9) * 28);
    expect(dHashFromJpeg(jpegOf(gradient))).toBe('ffffffffffffffff');
  });

  it('samples larger images down to 9x8', () => {
    const w = 90;
    const h = 80;
    const grey = Array.from({ length: w * h }, (_, i) => Math.floor(((i % w) / w) * 250));
    expect(dHashFromJpeg(jpegOf(grey, w, h))).toBe('ffffffffffffffff');
  });

  it('greyFromRgba converts pixels to luminance', () => {
    expect(greyFromRgba([255, 255, 255, 255, 0, 0, 0, 255])).toEqual([255, 0]);
  });
});

describe('hammingDistance / isNearDuplicate', () => {
  it('a hash is a duplicate of itself (distance 0)', () => {
    fc.assert(fc.property(hashArb, (h) => hammingDistance(h, h) === 0 && isNearDuplicate(h, h)));
  });

  it('is symmetric', () => {
    fc.assert(
      fc.property(
        hashArb,
        hashArb,
        (a, b) =>
          hammingDistance(a, b) === hammingDistance(b, a) &&
          isNearDuplicate(a, b) === isNearDuplicate(b, a)
      )
    );
  });

  it('is bounded 0..64', () => {
    fc.assert(
      fc.property(hashArb, hashArb, (a, b) => {
        const d = hammingDistance(a, b);
        return d >= 0 && d <= 64;
      })
    );
  });

  it('counts bits: threshold boundary', () => {
    const base = '0000000000000000';
    expect(isNearDuplicate(base, '000000000000001f')).toBe(true); // 5 bits
    expect(isNearDuplicate(base, '000000000000003f')).toBe(false); // 6 bits
    expect(DUPLICATE_THRESHOLD).toBe(5);
  });

  it('never matches invalid hashes (empty = not yet hashed)', () => {
    expect(isNearDuplicate('', '')).toBe(false);
    expect(() => hammingDistance('', 'abc')).toThrow();
  });
});

describe('findDuplicateMarks', () => {
  const shot = (id: string, takenAt: string, dHash: string) => ({ id, takenAt, dHash });

  it('keeps the oldest as the original and marks later look-alikes', () => {
    const marks = findDuplicateMarks([
      shot('b', '2026-11-02T00:00:00Z', 'ffffffffffffffff'),
      shot('a', '2026-11-01T00:00:00Z', 'fffffffffffffffe'),
      shot('c', '2026-11-03T00:00:00Z', '0000000000000000'),
    ]);
    const byId = Object.fromEntries(marks.map((m) => [m.id, m]));
    expect(byId.a).toEqual({ id: 'a', isDuplicate: false, duplicateOf: [] });
    expect(byId.b).toEqual({ id: 'b', isDuplicate: true, duplicateOf: ['a'] });
    expect(byId.c.isDuplicate).toBe(false);
  });

  it('ignores shots without a hash', () => {
    expect(findDuplicateMarks([shot('a', '2026-11-01T00:00:00Z', '')])).toEqual([]);
  });

  it('is independent of input order, and the oldest shot is never a duplicate', () => {
    const shotsArb = fc.array(
      fc.record({
        id: fc.uuid(),
        takenAt: fc
          .integer({ min: 1_700_000_000_000, max: 1_800_000_000_000 })
          .map((t) => new Date(t).toISOString()),
        dHash: hashArb,
      }),
      { minLength: 1, maxLength: 12 }
    );
    fc.assert(
      fc.property(shotsArb, (shots) => {
        const norm = (m: ReturnType<typeof findDuplicateMarks>) =>
          [...m].sort((x, y) => (x.id < y.id ? -1 : 1));
        const a = findDuplicateMarks(shots);
        const b = findDuplicateMarks([...shots].reverse());
        expect(norm(a)).toEqual(norm(b));
        const oldest = [...shots].sort((x, y) =>
          x.takenAt < y.takenAt ? -1 : x.takenAt > y.takenAt ? 1 : x.id < y.id ? -1 : 1
        )[0];
        expect(a.find((m) => m.id === oldest.id)?.isDuplicate).toBe(false);
      })
    );
  });
});
