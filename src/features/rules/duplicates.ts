/**
 * dHash + near-duplicate detection (FR-2.4, FR-3.2). Pure module: no native
 * imports, no I/O, so it is fully unit-testable.
 *
 * dHash: shrink the image to a 9x8 greyscale bitmap; for each of the 8 rows
 * compare each pixel with its right neighbour (8 bits per row, 64 bits total).
 * Stored as a 16-character lowercase hex string.
 */
import { decode as decodeJpeg } from 'jpeg-js';

export const DHASH_WIDTH = 9;
export const DHASH_HEIGHT = 8;
/** Hamming distance at or below which two shots are near-duplicates. */
export const DUPLICATE_THRESHOLD = 5;
export const DHASH_HEX_LENGTH = 16;

/** Luminance (0-255) from an RGBA buffer, one value per pixel. */
export function greyFromRgba(rgba: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    out.push(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
  }
  return out;
}

/**
 * 64-bit dHash from a 9x8 greyscale grid (row-major, 72 values).
 * Throws if the grid has the wrong size.
 */
export function dHashFromGrey(grey: ArrayLike<number>): string {
  if (grey.length !== DHASH_WIDTH * DHASH_HEIGHT) {
    throw new Error(`dHash needs ${DHASH_WIDTH * DHASH_HEIGHT} pixels, got ${grey.length}`);
  }
  let hex = '';
  for (let y = 0; y < DHASH_HEIGHT; y++) {
    let nibbleHi = 0;
    let nibbleLo = 0;
    for (let x = 0; x < DHASH_WIDTH - 1; x++) {
      const bit = grey[y * DHASH_WIDTH + x] < grey[y * DHASH_WIDTH + x + 1] ? 1 : 0;
      if (x < 4) nibbleHi = (nibbleHi << 1) | bit;
      else nibbleLo = (nibbleLo << 1) | bit;
    }
    hex += nibbleHi.toString(16) + nibbleLo.toString(16);
  }
  return hex;
}

/**
 * dHash from JPEG bytes of a (tiny) image. The caller shrinks the picture to
 * 9x8 first; if it is any other size we sample it down on the fly.
 */
export function dHashFromJpeg(bytes: Uint8Array): string {
  const img = decodeJpeg(bytes, { useTArray: true, formatAsRGBA: true });
  const grey = greyFromRgba(img.data);
  if (img.width === DHASH_WIDTH && img.height === DHASH_HEIGHT) return dHashFromGrey(grey);

  // Nearest-neighbour sample to 9x8 (only used if the resize step was skipped).
  const sampled: number[] = [];
  for (let y = 0; y < DHASH_HEIGHT; y++) {
    for (let x = 0; x < DHASH_WIDTH; x++) {
      const sx = Math.min(img.width - 1, Math.floor(((x + 0.5) * img.width) / DHASH_WIDTH));
      const sy = Math.min(img.height - 1, Math.floor(((y + 0.5) * img.height) / DHASH_HEIGHT));
      sampled.push(grey[sy * img.width + sx]);
    }
  }
  return dHashFromGrey(sampled);
}

export function isValidDHash(hash: string | null | undefined): hash is string {
  return typeof hash === 'string' && /^[0-9a-f]{16}$/.test(hash);
}

const POPCOUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];

/** Number of differing bits between two 16-char hex dHashes (0-64). */
export function hammingDistance(a: string, b: string): number {
  if (!isValidDHash(a) || !isValidDHash(b)) {
    throw new Error('hammingDistance needs two 16-char hex dHashes');
  }
  let dist = 0;
  for (let i = 0; i < DHASH_HEX_LENGTH; i++) {
    dist += POPCOUNT[parseInt(a[i], 16) ^ parseInt(b[i], 16)];
  }
  return dist;
}

/** Symmetric by construction: isNearDuplicate(a, b) === isNearDuplicate(b, a). */
export function isNearDuplicate(
  a: string,
  b: string,
  threshold: number = DUPLICATE_THRESHOLD
): boolean {
  if (!isValidDHash(a) || !isValidDHash(b)) return false;
  return hammingDistance(a, b) <= threshold;
}

export interface HashedShot {
  id: string;
  takenAt: string;
  dHash: string;
}

export interface DuplicateMark {
  id: string;
  isDuplicate: boolean;
  /** Ids of the older shots this one repeats (empty when not a duplicate). */
  duplicateOf: string[];
}

/**
 * Decide which shots are near-duplicates. The oldest shot of a look-alike
 * group stays the "original"; each later shot that matches an older one is
 * marked as a duplicate of it. Shots without a valid dHash are never marked.
 * Deterministic (ties on takenAt broken by id).
 */
export function findDuplicateMarks(
  shots: HashedShot[],
  threshold: number = DUPLICATE_THRESHOLD
): DuplicateMark[] {
  const hashed = shots
    .filter((s) => isValidDHash(s.dHash))
    .sort((a, b) =>
      a.takenAt < b.takenAt ? -1 : a.takenAt > b.takenAt ? 1 : a.id < b.id ? -1 : 1
    );

  const originals: HashedShot[] = [];
  const marks: DuplicateMark[] = [];
  for (const shot of hashed) {
    const matches = originals.filter((o) => isNearDuplicate(o.dHash, shot.dHash, threshold));
    if (matches.length > 0) {
      marks.push({ id: shot.id, isDuplicate: true, duplicateOf: matches.map((m) => m.id) });
    } else {
      originals.push(shot);
      marks.push({ id: shot.id, isDuplicate: false, duplicateOf: [] });
    }
  }
  return marks;
}
