import fc from 'fast-check';

import { analyzeText } from '../analyze';
import { extractDates, extractOtp, extractPhones, extractPrices, extractUrls } from '../extractors';

const REF = new Date('2026-11-28T09:00:00');

describe('extractOtp', () => {
  it('finds codes next to a keyword', () => {
    expect(extractOtp('Your verification code is 482913. Do not share it.')).toEqual({
      isOtp: true,
      otpValue: '482913',
    });
    expect(extractOtp('OTP: 5521 valid for 5 minutes')).toEqual({ isOtp: true, otpValue: '5521' });
  });
  it('ignores numbers without a keyword and prices', () => {
    expect(extractOtp('Meet at 4821 Main St').isOtp).toBe(false);
    expect(extractOtp('Use code SAVE20 to get Rs 1500 off').isOtp).toBe(false);
  });
});

describe('extractDates', () => {
  it('parses natural dates, forward-looking, as ISO', () => {
    const d = extractDates('Sale ends 5 Dec 2026 at 6pm', REF);
    expect(d).toHaveLength(1);
    expect(d[0].startsWith('2026-12-05')).toBe(true);
  });
  it('is empty for text without dates', () => {
    expect(extractDates('hello world', REF)).toEqual([]);
  });
});

describe('extractPrices', () => {
  it('handles Rs / PKR / $ / £ / € in several spellings', () => {
    expect(extractPrices('Rs. 1,500 or PKR 2000, $9.99, £5 and €12.50')).toEqual([
      { amount: 1500, currency: 'Rs' },
      { amount: 2000, currency: 'Rs' },
      { amount: 9.99, currency: '$' },
      { amount: 5, currency: '£' },
      { amount: 12.5, currency: '€' },
    ]);
    expect(extractPrices('only 2500 PKR today')).toEqual([{ amount: 2500, currency: 'Rs' }]);
  });
  it('de-duplicates', () => {
    expect(extractPrices('Rs 500 Rs 500')).toHaveLength(1);
  });
});

describe('extractUrls', () => {
  it('finds links and trims punctuation', () => {
    expect(extractUrls('see https://example.com/a?b=1, and www.foo.pk.')).toEqual([
      'https://example.com/a?b=1',
      'www.foo.pk',
    ]);
  });
});

describe('extractPhones', () => {
  it('finds Pakistani and international numbers, not prices or dates', () => {
    expect(extractPhones('Call 0300-1234567 or +92 321 7654321')).toEqual([
      '0300-1234567',
      '+92 321 7654321',
    ]);
    expect(extractPhones('Total 1500 on 12/11/2026')).toEqual([]);
  });
});

describe('analyzeText', () => {
  it('combines extractors; OTP messages carry no dates', () => {
    const r = analyzeText('Your OTP is 123456, valid until tomorrow 5pm', REF);
    expect(r.isOtp).toBe(true);
    expect(r.dates).toEqual([]);
    const deal = analyzeText('50% off, Rs 999 only! Ends 2 Dec. Order at https://shop.pk', REF);
    expect(deal.isOtp).toBe(false);
    expect(deal.prices[0]).toEqual({ amount: 999, currency: 'Rs' });
    expect(deal.urls).toEqual(['https://shop.pk']);
    expect(deal.dates.length).toBe(1);
  });
  it('handles null / empty', () => {
    expect(analyzeText(undefined).isOtp).toBe(false);
    expect(analyzeText('').urls).toEqual([]);
  });
});

describe('property: extractors are pure and total', () => {
  it('never throw and are deterministic on arbitrary text (incl. Roman Urdu / unicode)', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (s) => {
        const a = analyzeText(s, REF);
        const b = analyzeText(s, REF);
        expect(a).toEqual(b);
        expect(Array.isArray(a.dates) && Array.isArray(a.prices)).toBe(true);
      }),
      { numRuns: 200 }
    );
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(() => analyzeText(s, REF)).not.toThrow();
      }),
      { numRuns: 200 }
    );
  });
  it('does not mutate shared state between calls (global regex safety)', () => {
    const s = 'call 0300-1234567 visit https://a.pk Rs 100';
    expect(analyzeText(s, REF)).toEqual(analyzeText(s, REF));
  });
});
