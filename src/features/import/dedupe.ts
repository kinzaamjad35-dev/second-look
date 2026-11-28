/**
 * Post-import pass (FR-2.4, FR-3.2). Dependencies injected so it is unit-testable.
 *
 * 1. Backfill: hash shots that have no dHash yet (imported by an older build,
 *    or hashing failed at import time) and fill in missing file sizes.
 * 2. Mark near-duplicates (Hamming <= 5) across the whole library, writing
 *    only the rows whose mark actually changed.
 */
import { findDuplicateMarks, isValidDHash } from '@/src/features/rules/duplicates';

export interface DedupeRow {
  id: string;
  assetId: string | null;
  takenAt: string;
  thumbPath: string;
  dHash: string;
  fileSize: number;
  isDuplicate: boolean;
  duplicateOf: string[];
}

export interface DedupeDeps {
  listRows(): Promise<DedupeRow[]>;
  computeHash(thumbPath: string): Promise<string>;
  saveHash(id: string, dHash: string): Promise<void>;
  fileSizeFor?(assetId: string): Promise<number>;
  saveFileSize?(id: string, size: number): Promise<void>;
  saveMark(id: string, isDuplicate: boolean, duplicateOf: string[]): Promise<void>;
  isCancelled?(): boolean;
}

export interface DedupeResult {
  hashed: number;
  sized: number;
  marked: number;
}

/** Max rows backfilled per pass so one scan never stalls on a huge library. */
export const BACKFILL_LIMIT = 300;
export const SIZE_BACKFILL_LIMIT = 100;

const sameIds = (a: string[], b: string[]) =>
  a.length === b.length && a.every((v, i) => v === b[i]);

export async function backfillAndMarkDuplicates(deps: DedupeDeps): Promise<DedupeResult> {
  const result: DedupeResult = { hashed: 0, sized: 0, marked: 0 };
  let rows = await deps.listRows();

  // 1a. dHash backfill
  let budget = BACKFILL_LIMIT;
  for (const row of rows) {
    if (budget <= 0 || deps.isCancelled?.()) break;
    if (isValidDHash(row.dHash)) continue;
    budget--;
    try {
      const hash = await deps.computeHash(row.thumbPath);
      if (!isValidDHash(hash)) continue;
      await deps.saveHash(row.id, hash);
      row.dHash = hash;
      result.hashed++;
    } catch {
      // Leave it empty; it is retried on the next pass.
    }
  }

  // 1b. file size backfill
  if (deps.fileSizeFor && deps.saveFileSize) {
    let sizeBudget = SIZE_BACKFILL_LIMIT;
    for (const row of rows) {
      if (sizeBudget <= 0 || deps.isCancelled?.()) break;
      if (row.fileSize > 0 || !row.assetId) continue;
      sizeBudget--;
      try {
        const size = await deps.fileSizeFor(row.assetId);
        if (size > 0) {
          await deps.saveFileSize(row.id, size);
          row.fileSize = size;
          result.sized++;
        }
      } catch {
        // size stays 0
      }
    }
  }

  // 2. duplicate marks
  if (deps.isCancelled?.()) return result;
  const marks = findDuplicateMarks(rows);
  const current = new Map(rows.map((r) => [r.id, r]));
  for (const mark of marks) {
    const row = current.get(mark.id);
    if (!row) continue;
    if (row.isDuplicate === mark.isDuplicate && sameIds(row.duplicateOf, mark.duplicateOf))
      continue;
    await deps.saveMark(mark.id, mark.isDuplicate, mark.duplicateOf);
    result.marked++;
  }
  rows = [];
  return result;
}
