/**
 * Copy-text and open-link selection (FR-9.2, FR-9.3). Pure.
 *
 * "Copy text" always copies the REDACTED OCR text — never raw — so a pasted
 * screenshot never leaks an OTP, card or CNIC.
 */
import { redact } from '@/src/features/privacy/redact';
import type { Shot } from '@/src/features/library/types';

export type ClipShot = Pick<Shot, 'ocrText' | 'title' | 'fileName' | 'urls'>;

/**
 * The text a "Copy text" tap puts on the clipboard. Redacted OCR when present,
 * otherwise the title / file name (there is nothing else to copy).
 */
export function copyableText(shot: ClipShot): string {
  if (shot.ocrText && shot.ocrText.trim().length > 0) return redact(shot.ocrText);
  return shot.title ?? shot.fileName;
}

/** The URL "Open link" should open: the first extracted URL, or null. */
export function firstUrl(shot: ClipShot): string | null {
  return shot.urls.length > 0 ? shot.urls[0] : null;
}
