import fc from 'fast-check';

import { redact } from '../redact';

const digits = (n: number) =>
  fc.array(fc.integer({ min: 0, max: 9 }), { minLength: n, maxLength: n }).map((a) => a.join(''));
const words = fc.stringMatching(/^[a-z ]{0,30}$/);

describe('redact examples', () => {
  it('masks OTP, card, CNIC, email and phone', () => {
    const text =
      'Your code is 482913. Card 4111 1111 1111 1111, CNIC 35202-1234567-1, mail a.b@x.com, call 0300-1234567.';
    const out = redact(text);
    expect(out).not.toMatch(/482913/);
    expect(out).not.toMatch(/4111/);
    expect(out).not.toMatch(/35202/);
    expect(out).not.toMatch(/a\.b@x\.com/);
    expect(out).not.toMatch(/0300/);
    expect(out).toContain('[hidden card]');
    expect(out).toContain('[hidden ID]');
  });
  it('keeps normal prices and years', () => {
    expect(redact('Sale Rs 1500 until 2026, only $99.50')).toBe(
      'Sale Rs 1500 until 2026, only $99.50'
    );
  });
  it('handles empty/null', () => {
    expect(redact('')).toBe('');
    expect(redact(null)).toBe('');
  });
});

describe('redact properties', () => {
  it('never leaves a bare 6-digit code (also 4-8 digit codes next to a keyword)', () => {
    fc.assert(
      fc.property(words, digits(6), words, (a, code, b) => {
        expect(redact(`${a} ${code} ${b}`)).not.toMatch(/(?<!\d)\d{6}(?!\d)/);
      })
    );
    fc.assert(
      fc.property(
        fc.constantFrom('OTP', 'code', 'PIN', 'verification code'),
        fc.integer({ min: 4, max: 8 }).chain((n) => digits(n)),
        (kw, code) => {
          expect(redact(`Your ${kw} is ${code}`)).not.toContain(code);
        }
      )
    );
  });
  it('never leaves a 13-19 digit card-like number', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 13, max: 19 }).chain((n) => digits(n)),
        fc.constantFrom('', ' ', '-'),
        words,
        (num, sep, ctx) => {
          const spaced = num.replace(/(\d{4})(?=\d)/g, `$1${sep}`);
          const out = redact(`${ctx} ${spaced} ${ctx}`);
          expect(out).not.toMatch(/\d(?:[ -]?\d){12,18}/);
        }
      )
    );
  });
  it('never leaves a CNIC', () => {
    fc.assert(
      fc.property(digits(5), digits(7), digits(1), words, (a, b, c, ctx) => {
        expect(redact(`${ctx} ${a}-${b}-${c} ${ctx}`)).not.toMatch(/\d{5}-\d{7}-\d/);
      })
    );
  });
  it('is idempotent and total', () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const once = redact(s);
        expect(redact(once)).toBe(once);
      }),
      { numRuns: 300 }
    );
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (s) => {
        const once = redact(s);
        expect(redact(once)).toBe(once);
      }),
      { numRuns: 200 }
    );
  });
});
