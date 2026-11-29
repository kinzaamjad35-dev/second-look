/**
 * Rules engine extractors (FR-3.1). Pure, total (never throw), no device APIs.
 * Input is OCR text; output is plain data.
 */
import * as chrono from 'chrono-node';

// ─── OTP ─────────────────────────────────────────────────────────────────────

/** Words that mark a message as carrying a one-time code. */
export const OTP_KEYWORD =
  /\b(otp|one[- ]?time|verification|verify|passcode|password|code|pin|2fa|security code|login code)\b/i;

export interface OtpResult {
  isOtp: boolean;
  otpValue?: string;
}

/**
 * A standalone 4-8 digit run that is not part of a price or a longer number.
 * Shared with the redactor (privacy/redact.ts). Global: use matchAll/replace.
 */
export const CODE_RUN =
  /(?<![\d.,$£€])(?<!(?:Rs|PKR|USD|GBP|EUR)\.?\s?)(\d{4,8})(?!\d|[.,]\d|\s?(?:Rs|PKR|USD|GBP|EUR)\b)/gi;

/** A 4-8 digit code next to an OTP keyword ("Your code is 482913"). */
export function extractOtp(text: string): OtpResult {
  if (!text || !OTP_KEYWORD.test(text)) return { isOtp: false };
  const match = new RegExp(CODE_RUN.source, 'i').exec(text);
  return match ? { isOtp: true, otpValue: match[1] } : { isOtp: false };
}

// ─── Dates ───────────────────────────────────────────────────────────────────

/** Dates/times mentioned in the text as ISO strings, soonest first. `ref` = "now". */
export function extractDates(text: string, ref: Date = new Date()): string[] {
  if (!text) return [];
  try {
    const found = chrono
      .parse(text, ref, { forwardDate: true })
      .map((r) => r.date())
      .filter((d) => !Number.isNaN(d.getTime()))
      .map((d) => d.toISOString());
    return [...new Set(found)].sort();
  } catch {
    return [];
  }
}

// ─── Prices ──────────────────────────────────────────────────────────────────

export interface Price {
  amount: number;
  currency: string;
}

const CURRENCY_CANON: Record<string, string> = {
  rs: 'Rs',
  'rs.': 'Rs',
  pkr: 'Rs',
  $: '$',
  usd: '$',
  '£': '£',
  gbp: '£',
  '€': '€',
  eur: '€',
};

const AMOUNT = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?`;
const CUR = String.raw`Rs\.?|PKR|USD|GBP|EUR|\$|£|€`;
const PRICE_PREFIX = new RegExp(String.raw`(${CUR})\s?(${AMOUNT})`, 'gi');
const PRICE_SUFFIX = new RegExp(
  String.raw`(?<![\d.,])(${AMOUNT})\s?(Rs\.?|PKR|USD|GBP|EUR)(?![A-Za-z])`,
  'gi'
);

function toPrice(cur: string, raw: string): Price | null {
  const amount = Number(raw.replace(/,/g, ''));
  const currency = CURRENCY_CANON[cur.toLowerCase()];
  if (!currency || !Number.isFinite(amount)) return null;
  return { amount, currency };
}

/** Prices in Rs/PKR/$/£/€ in order of appearance, de-duplicated. */
export function extractPrices(text: string): Price[] {
  if (!text) return [];
  const hits: Array<{ index: number; price: Price }> = [];
  for (const m of text.matchAll(PRICE_PREFIX)) {
    const p = toPrice(m[1], m[2]);
    if (p) hits.push({ index: m.index ?? 0, price: p });
  }
  for (const m of text.matchAll(PRICE_SUFFIX)) {
    const p = toPrice(m[2], m[1]);
    if (p) hits.push({ index: m.index ?? 0, price: p });
  }
  hits.sort((a, b) => a.index - b.index);
  const seen = new Set<string>();
  const out: Price[] = [];
  for (const { price } of hits) {
    const key = `${price.currency}${price.amount}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(price);
    }
  }
  return out;
}

// ─── URLs ────────────────────────────────────────────────────────────────────

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi;

/** http(s) and www links, trailing punctuation trimmed, de-duplicated. */
export function extractUrls(text: string): string[] {
  if (!text) return [];
  const urls = (text.match(URL_PATTERN) ?? []).map((u) => u.replace(/[.,;:!?]+$/, ''));
  return [...new Set(urls.filter((u) => u.length > 4))];
}

// ─── Phones ──────────────────────────────────────────────────────────────────

/** Candidate phone spans; validated by digit count in `extractPhones`. */
export const PHONE_PATTERN = /(?<![\d\w])\+?\(?\d[\d\s().-]{7,17}\d(?![\d\w])/g;

export function isPhoneLike(candidate: string): boolean {
  const digits = candidate.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return false;
  const t = candidate.trim();
  // Must start like a phone number: +cc..., 0..., or a bracketed area code.
  return t.startsWith('+') || t.startsWith('0') || t.startsWith('(');
}

/** Phone numbers (Pakistani and international), de-duplicated. */
export function extractPhones(text: string): string[] {
  if (!text) return [];
  const found = (text.match(PHONE_PATTERN) ?? []).map((p) => p.trim()).filter(isPhoneLike);
  return [...new Set(found)];
}
