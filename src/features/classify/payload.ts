/**
 * Smart sorting payload rules (task 13, FR-4.2, design.md §3). Pure.
 *  - Only pending (or previously failed), non-OTP, non-duplicate, active shots go out.
 *  - Never when Smart sorting is off, never demo items.
 *  - Images: long edge <= 1024px, JPEG quality ~0.6, batches of at most 4.
 */
import type { Shot } from '@/src/features/library/types';

export const MAX_EDGE = 1024;
export const JPEG_QUALITY = 0.6;
export const BATCH_SIZE = 4;
/** Cap per scan so a big library is sorted over several runs. */
export const MAX_PER_RUN = 40;

export type Sendable = Pick<
  Shot,
  | 'id'
  | 'assetId'
  | 'width'
  | 'height'
  | 'isOtp'
  | 'isDuplicate'
  | 'classifyStatus'
  | 'status'
  | 'takenAt'
>;

export function isSendable(shot: Sendable): boolean {
  return (
    !!shot.assetId &&
    shot.status === 'active' &&
    !shot.isOtp &&
    !shot.isDuplicate &&
    (shot.classifyStatus === 'pending' || shot.classifyStatus === 'error')
  );
}

/** Newest first (what the user is most likely to want sorted), capped. */
export function selectPending<T extends Sendable>(shots: T[], limit = MAX_PER_RUN): T[] {
  return shots
    .filter(isSendable)
    .sort((a, b) => (a.takenAt < b.takenAt ? 1 : a.takenAt > b.takenAt ? -1 : 0))
    .slice(0, limit);
}

export function chunk<T>(items: T[], size = BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Resize target that keeps the aspect ratio with the long edge <= max.
 * Returns null when the image is already small enough (no resize needed).
 */
export function targetSize(
  width: number,
  height: number,
  max: number = MAX_EDGE
): { width: number; height: number } | null {
  if (!(width > 0) || !(height > 0)) return null;
  const long = Math.max(width, height);
  if (long <= max) return null;
  const scale = max / long;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
