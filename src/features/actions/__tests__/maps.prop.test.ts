/**
 * Property tests for the Maps deep link (FR-9.1): keyless URL, safe encoding.
 */
import fc from 'fast-check';

import { mapsQuery, mapsUrl, MAPS_SEARCH_BASE } from '../maps';

const queryArb = fc
  .string({ minLength: 0, maxLength: 60 })
  .filter((s) => !/[\u0000-\u001f]/.test(s));

describe('mapsUrl properties', () => {
  // **Validates: FR-9.1**
  it('always builds a keyless maps search URL whose query round-trips', () => {
    fc.assert(
      fc.property(queryArb, (q) => {
        const url = mapsUrl(q);
        expect(url.startsWith(`${MAPS_SEARCH_BASE}&query=`)).toBe(true);
        const decoded = decodeURIComponent(url.slice(`${MAPS_SEARCH_BASE}&query=`.length));
        expect(decoded).toBe(q.trim());
        // Encoded URL contains no raw spaces or newlines.
        expect(url).not.toMatch(/\s/);
      })
    );
  });

  // **Validates: FR-9.1**
  it('mapsQuery is total and always returns a non-empty string for a titled shot', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[\x20-\x7E]{1,30}$/),
        fc.option(fc.stringMatching(/^[\x20-\x7E]{0,40}$/), { nil: undefined }),
        (fileName, title) => {
          const q = mapsQuery({
            place: undefined,
            title: title ?? undefined,
            fileName,
          });
          expect(typeof q).toBe('string');
          const trimmed = title?.trim();
          const expected = trimmed && trimmed.length > 0 ? trimmed : fileName;
          expect(q).toBe(expected);
          expect(q.length).toBeGreaterThan(0);
        }
      )
    );
  });
});
