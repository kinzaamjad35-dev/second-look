/**
 * Property tests for the clipboard selection (FR-9.2, FR-9.3).
 * "Copy text" must never leak a bare OTP, card or CNIC.
 */
import fc from 'fast-check';

import { redact } from '@/src/features/privacy/redact';

import { copyableText, firstUrl } from '../clipboard';

const words = fc
  .stringMatching(/^[a-z A-Z]{0,15}$/)
  // filler words must not read as a currency prefix: "rs 100000" is a price,
  // not an OTP, and is (correctly) left alone by the redactor.
  .filter((w) => !/\b(rs|pkr|usd|gbp|eur|rs\.|pkr\.|usd\.|gbp\.|eur\.)\b/i.test(w));
const digits = (n: number) =>
  fc.integer({ min: 10 ** (n - 1), max: 10 ** n - 1 }).map((v) => String(v));

describe('copyableText properties', () => {
  // **Validates: FR-9.2**
  it('equals redact(ocrText) whenever OCR text exists', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 200 }).filter((s) => s.trim().length > 0), (ocr) => {
        expect(copyableText({ ocrText: ocr, title: 't', fileName: 'f.png', urls: [] })).toBe(
          redact(ocr)
        );
      })
    );
  });

  // **Validates: FR-9.2**
  it('never contains a bare 6-digit code, card-like number or CNIC', () => {
    fc.assert(
      fc.property(words, digits(6), digits(16), digits(5), digits(7), digits(1), (a, otp, card, c1, c2, c3) => {
        const text = copyableText({
          ocrText: `${a} ${otp} ${card} ${c1}-${c2}-${c3} ${a}`,
          title: 't',
          fileName: 'f.png',
          urls: [],
        });
        expect(text).not.toMatch(/(?<!\d)\d{6}(?!\d)/);
        expect(text).not.toMatch(/(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/);
        expect(text).not.toMatch(/\d{5}-\d{7}-\d/);
      })
    );
  });

  // **Validates: FR-9.2**
  it('is total and deterministic (idempotent on the same shot)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), fc.stringMatching(/^[\x20-\x7E]{0,20}$/), (ocr, title) => {
        const s = { ocrText: ocr, title, fileName: 'f.png', urls: [] as string[] };
        expect(() => copyableText(s)).not.toThrow();
        expect(copyableText(s)).toBe(copyableText(s));
      })
    );
  });
});

describe('firstUrl properties', () => {
  // **Validates: FR-9.3**
  it('returns the first URL of a non-empty list, null otherwise', () => {
    fc.assert(
      fc.property(
        fc.array(fc.webUrl(), { maxLength: 5 }),
        (urls) => {
          const r = firstUrl({ ocrText: undefined, title: 't', fileName: 'f.png', urls });
          expect(r).toBe(urls.length > 0 ? urls[0] : null);
        }
      )
    );
  });
});
