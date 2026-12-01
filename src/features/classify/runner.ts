/**
 * Smart sorting run loop (task 13/14). Dependencies injected, so it is unit-testable.
 * Error table from design.md §3 / §5:
 *   400 -> mark the batch 'error' and keep going
 *   413 -> retry the batch one image at a time, once
 *   429 / 5xx / offline -> stop the run, fall back to rules-only (non-blocking)
 */
import type { Shot } from '@/src/features/library/types';

import { mergeResult, type AiItem, type ShotPatch } from './merge';
import { BATCH_SIZE, chunk, selectPending } from './payload';

export type ClassifyOutcome =
  | { kind: 'ok'; results: Array<AiItem | null> }
  | { kind: 'bad-request' }
  | { kind: 'too-large' }
  | { kind: 'rate-limited' }
  | { kind: 'error' };

export interface SortDeps {
  listShots(): Promise<Shot[]>;
  /** Downscale the original to a <=1024px JPEG and return its URI. May throw. */
  prepare(shot: Shot): Promise<string>;
  classify(imageUris: string[]): Promise<ClassifyOutcome>;
  save(id: string, patch: ShotPatch): Promise<void>;
  now?(): Date;
  isCancelled?(): boolean;
  onBatchSaved?(): void;
}

export interface SortResult {
  sorted: number;
  failed: number;
  /** Why the run stopped early, if it did. */
  stoppedBy: 'rate-limited' | 'error' | 'cancelled' | null;
  /** Shots that were eligible when the run started. */
  eligible: number;
}

export async function runSmartSorting(
  deps: SortDeps,
  limit?: number,
  concurrency = 1
): Promise<SortResult> {
  const now = () => deps.now?.() ?? new Date();
  const pending = selectPending(await deps.listShots(), limit);
  const result: SortResult = { sorted: 0, failed: 0, stoppedBy: null, eligible: pending.length };

  const markFailed = async (shot: Shot) => {
    result.failed++;
    await deps.save(shot.id, mergeResult(shot, null, now()));
  };

  const queue = chunk(pending, BATCH_SIZE);

  /** Process one batch. Returns false when the whole run must stop. */
  const processBatch = async (batch: Shot[]): Promise<boolean> => {
    // Prepare images; a shot we cannot read is failed on its own.
    const ready: Array<{ shot: Shot; uri: string }> = [];
    for (const shot of batch) {
      try {
        ready.push({ shot, uri: await deps.prepare(shot) });
      } catch {
        await markFailed(shot);
      }
    }
    if (ready.length === 0) return true;

    let outcome = await deps.classify(ready.map((r) => r.uri));

    if (outcome.kind === 'too-large') {
      // Retry once, one image per request.
      const results: Array<AiItem | null> = [];
      for (const r of ready) {
        const single = await deps.classify([r.uri]);
        if (single.kind === 'ok') results.push(single.results[0] ?? null);
        else if (single.kind === 'rate-limited' || single.kind === 'error') {
          outcome = single;
          break;
        } else results.push(null);
      }
      if (outcome.kind === 'too-large') outcome = { kind: 'ok', results };
    }

    if (outcome.kind === 'rate-limited' || outcome.kind === 'error') {
      result.stoppedBy ??= outcome.kind;
      return false; // rules-only fallback: leave the rest pending, retry next scan
    }

    const results = outcome.kind === 'ok' ? outcome.results : [];
    for (let i = 0; i < ready.length; i++) {
      const item = results[i] ?? null;
      await deps.save(ready[i].shot.id, mergeResult(ready[i].shot, item, now()));
      if (item) result.sorted++;
      else result.failed++;
    }
    deps.onBatchSaved?.();
    return true;
  };

  // Worker pool: up to `concurrency` batches in flight, newest shots first.
  const worker = async () => {
    while (queue.length > 0 && result.stoppedBy === null) {
      if (deps.isCancelled?.()) {
        result.stoppedBy = 'cancelled';
        return;
      }
      const batch = queue.shift();
      if (!batch) return;
      if (!(await processBatch(batch))) return;
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));

  return result;
}
