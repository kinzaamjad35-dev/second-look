/**
 * One call that runs every rules extractor over a shot's OCR text (FR-3.1).
 * Pure and total.
 */
import {
  extractDates,
  extractOtp,
  extractPhones,
  extractPrices,
  extractUrls,
  type Price,
} from './extractors';

export interface RulesResult {
  isOtp: boolean;
  otpValue?: string;
  dates: string[];
  prices: Price[];
  urls: string[];
  phones: string[];
}

export function analyzeText(text: string | undefined | null, ref: Date = new Date()): RulesResult {
  const t = typeof text === 'string' ? text : '';
  const otp = extractOtp(t);
  return {
    ...otp,
    // Dates inside an OTP message are noise (expiry of the code, not the user's plans).
    dates: otp.isOtp ? [] : extractDates(t, ref),
    prices: extractPrices(t),
    urls: extractUrls(t),
    phones: extractPhones(t),
  };
}
