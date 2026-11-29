/**
 * Rules engine — pure TS extractors (FR-3).
 * Detects: OTPs, dates, prices, URLs, phone numbers, dHash duplicates.
 * No device APIs — fully testable in Jest.
 */
export * from './extractors';
export * from './duplicates';
export { analyzeText, type RulesResult } from './analyze';
