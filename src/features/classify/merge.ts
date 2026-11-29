/**
 * Merge + redact pipeline (task 14, FR-4.4 / 4.5). Pure.
 *
 * - ocrText, title and reason are redacted BEFORE anything is saved.
 * - Rules override AI: an OTP found by the rules is always junk; a duplicate
 *   stays a duplicate; the AI can never clear either.
 * - If the AI result is missing/malformed, fall back to rules-only (the shot is
 *   marked classifyStatus 'error' so the next scan can retry).
 */
import { redact } from '@/src/features/privacy/redact';
import { analyzeText } from '@/src/features/rules/analyze';
import type { Shot } from '@/src/features/library/types';

/** One item as returned by /api/classify (matches api/_lib/classify.ts). */
export interface AiItem {
  ocrText: string;
  category: NonNullable<Shot['category']>;
  title: string;
  reason: string;
  dates: string[];
  expiresAt?: string | null;
  price?: { amount: number; currency: string } | null;
  place?: { name: string; address: string } | null;
  urls: string[];
  confidence: number;
}

/** The facts about a shot that the rules own. */
export type MergeBase = Pick<
  Shot,
  'isOtp' | 'isDuplicate' | 'dates' | 'urls' | 'phones' | 'prices'
>;

export type ShotPatch = Partial<
  Pick<
    Shot,
    | 'ocrStatus'
    | 'ocrText'
    | 'isOtp'
    | 'otpValue'
    | 'dates'
    | 'expiresAt'
    | 'prices'
    | 'urls'
    | 'phones'
    | 'isDuplicate'
    | 'category'
    | 'title'
    | 'reason'
    | 'aiPrice'
    | 'place'
    | 'confidence'
    | 'classifyStatus'
  >
>;

const uniqSorted = (xs: string[]) => [...new Set(xs)].sort();
const validIso = (s: string) => !Number.isNaN(Date.parse(s));

export function mergeResult(base: MergeBase, ai: AiItem | null, ref: Date = new Date()): ShotPatch {
  if (!ai) {
    // Rules-only fallback: keep what the rules already know, mark for retry.
    return {
      isOtp: base.isOtp,
      isDuplicate: base.isDuplicate,
      ...(base.isOtp ? { category: 'junk' as const } : {}),
      classifyStatus: 'error',
    };
  }

  // Rules run on the RAW text (so they can see an OTP), results are stored redacted.
  const rules = analyzeText(ai.ocrText, ref);
  const isOtp = base.isOtp || rules.isOtp;
  const redactedText = redact(ai.ocrText);

  const dates = isOtp
    ? []
    : uniqSorted([...base.dates, ...rules.dates, ...ai.dates.filter(validIso)]);
  const expires = ai.expiresAt && validIso(ai.expiresAt) ? ai.expiresAt : undefined;

  return {
    ocrStatus: 'done',
    ocrText: redactedText,
    isOtp,
    // The code itself is never stored.
    otpValue: undefined,
    isDuplicate: base.isDuplicate,
    category: isOtp ? 'junk' : ai.category,
    title: redact(ai.title) || undefined,
    reason: isOtp ? 'A one-time code. Safe to bury.' : redact(ai.reason) || undefined,
    dates,
    expiresAt: isOtp ? undefined : expires,
    prices: rules.prices.length > 0 ? rules.prices : base.prices,
    aiPrice: ai.price ?? rules.prices[0],
    place: ai.place ?? undefined,
    urls: uniqSorted([...base.urls, ...rules.urls, ...ai.urls]),
    phones: uniqSorted([...base.phones, ...rules.phones]),
    confidence: ai.confidence,
    classifyStatus: 'done',
  };
}
