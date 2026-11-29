/**
 * Redactor (FR-4.4). Masks sensitive strings in OCR text before anything is
 * saved or sent anywhere: OTP codes, 13-19 digit card-like numbers, Pakistani
 * CNIC (xxxxx-xxxxxxx-x), emails and phone numbers.
 *
 * Pure, total and idempotent. Replacement tokens deliberately contain no OTP
 * keywords or digits, so a second pass never changes the result.
 */
import { CODE_RUN, OTP_KEYWORD, PHONE_PATTERN, isPhoneLike } from '@/src/features/rules/extractors';

export const MASK = {
  cnic: '[hidden ID]',
  card: '[hidden card]',
  email: '[hidden email]',
  phone: '[hidden phone]',
  otp: '[hidden number]',
} as const;

const CNIC = /(?<!\d)\d{5}-\d{7}-\d(?!\d)/g;
const CARD = /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const NEAR = 40;

function maskOtpCodes(text: string): string {
  // Keyword positions, so a code "near" one is masked.
  const kw = new RegExp(OTP_KEYWORD.source, 'gi');
  const spots: Array<[number, number]> = [];
  for (const m of text.matchAll(kw)) spots.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);

  return text.replace(CODE_RUN, (digits, _g, offset: number) => {
    const end = offset + digits.length;
    const nearKeyword = spots.some(([s, e]) => s - NEAR <= end && e + NEAR >= offset);
    // Any standalone 6-digit number is treated as a code even without a keyword
    // (prices carry a currency symbol or separators and are excluded by CODE_RUN).
    return nearKeyword || digits.length === 6 ? MASK.otp : digits;
  });
}

export function redact(text: string | null | undefined): string {
  if (typeof text !== 'string' || text.length === 0) return '';
  let out = text;
  out = out.replace(CNIC, MASK.cnic);
  out = out.replace(CARD, MASK.card);
  out = out.replace(EMAIL, MASK.email);
  out = out.replace(PHONE_PATTERN, (m) => (isPhoneLike(m) ? MASK.phone : m));
  out = maskOtpCodes(out);
  return out;
}
