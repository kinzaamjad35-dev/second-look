/**
 * Manual "pick screenshots" fallback decision (FR-2.5).
 *
 * Pure module: decides when the Library should offer the document-picker
 * fallback. Called with the outcome of the album/asset scan.
 *
 * Cases that trigger the offer:
 *  - album detection found no screenshot album (some Android devices), or
 *  - a completed scan found zero assets and the library is still empty.
 * Never offered on web (Demo mode / file-picker is a separate web path) or
 * when the user already has imported shots.
 */
import type { ScanPlatform } from './screenshotDetection';

export interface FallbackInput {
  platform: ScanPlatform;
  /** Screenshot album reachable (hasScreenshotAlbum); false when detection found nothing. */
  albumFound: boolean | null;
  /** Total assets seen by the last completed scan (imported + skipped + failed). */
  assetsFound: number;
  /** Shots currently stored locally. */
  libraryCount: number;
  /** True while a scan is still running (do not offer mid-scan). */
  scanning?: boolean;
}

export function shouldOfferManualPickup(input: FallbackInput): boolean {
  if (input.platform === 'web' || input.platform === 'other') return false;
  if (input.scanning) return false;
  if (input.libraryCount > 0) return false;
  const noAlbum = input.albumFound === false;
  const nothingFound = input.assetsFound === 0;
  return (noAlbum || nothingFound) && nothingFound;
}

/**
 * Copy for the fallback button/empty state, keyed to why it is being offered.
 */
export function fallbackMessage(input: FallbackInput): string {
  if (input.albumFound === false) {
    return "We couldn't find a Screenshots album on this device. Pick screenshots yourself and we'll import them the same way.";
  }
  return 'No screenshots were found. If your screenshots are stored somewhere unusual, pick them yourself.';
}
