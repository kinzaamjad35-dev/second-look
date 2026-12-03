/**
 * Import pipeline core (FR-2): scan → thumbnail → SQLite upsert → lastScanAt.
 *
 * Dependencies are injected so the loop is unit-testable without native modules.
 * startScan.ts wires the real expo-media-library / image-manipulator / SQLite deps.
 */
import { describeError, type FileFailure } from './importErrors';
import { nextLastScanAt, shotIdForAsset } from './screenshotDetection';
import type { MediaAsset } from './mediaLibrary';

export interface ImportedShotRow {
  id: string;
  assetId: string;
  fileName: string;
  fileSize: number;
  width: number;
  height: number;
  takenAt: string;
  ingestedAt: string;
  thumbPath: string;
  /** 64-bit dHash (16 hex chars), or '' if hashing failed (retried by the backfill). */
  dHash?: string;
}

export interface ScanDeps {
  getLastScanAt(): Promise<string | null>;
  setLastScanAt(iso: string): Promise<void>;
  scan(lastScanAt: string | null, limit: number): Promise<MediaAsset[]>;
  exists(assetId: string): Promise<boolean>;
  makeThumbnail(asset: MediaAsset): Promise<string>;
  /** dHash of the freshly made thumbnail. Optional; failures never fail the import. */
  hash?(thumbPath: string): Promise<string>;
  /** Original file size in bytes. Optional; failures store 0 (backfilled later). */
  fileSize?(asset: MediaAsset): Promise<number>;
  upsert(row: ImportedShotRow): Promise<void>;
  now(): Date;
  /** Called after every batch so the UI can refresh. */
  onProgress?(progress: ScanProgress): void;
  isCancelled?(): boolean;
}

export interface ScanProgress {
  imported: number;
  skipped: number;
  failed: number;
  /** Per-file failures (fileName + reason + stage); never silently dropped. */
  failures: FileFailure[];
}

export interface ScanResult extends ScanProgress {
  lastScanAt: string | null;
}

/** Build the row we store for a newly imported asset. */
export function rowForAsset(
  asset: MediaAsset,
  thumbPath: string,
  now: Date,
  extras: { dHash?: string; fileSize?: number } = {}
): ImportedShotRow {
  return {
    id: shotIdForAsset(asset.id),
    assetId: asset.id,
    fileName: asset.filename,
    fileSize: extras.fileSize ?? 0,
    width: asset.width,
    height: asset.height,
    takenAt: new Date(asset.creationTime).toISOString(),
    ingestedAt: now.toISOString(),
    thumbPath,
    dHash: extras.dHash ?? '',
  };
}

/** Run an optional enrichment step; any failure or missing step yields the fallback. */
async function settle<T>(fn: () => Promise<T> | undefined, fallback: T): Promise<T> {
  try {
    return (await fn()) ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * Import all screenshots newer than lastScanAt, in batches of `batchSize`
 * (oldest first). lastScanAt advances after each batch, so an interrupted
 * scan resumes where it stopped. Per-file failures are counted and skipped.
 */
export async function runScan(
  deps: ScanDeps,
  options: { full?: boolean; batchSize?: number; maxBatches?: number } = {}
): Promise<ScanResult> {
  const batchSize = options.batchSize ?? 200;
  const maxBatches = options.maxBatches ?? 50;
  let lastScanAt = options.full ? null : await deps.getLastScanAt();
  const progress: ScanProgress = { imported: 0, skipped: 0, failed: 0, failures: [] };

  for (let batch = 0; batch < maxBatches; batch++) {
    if (deps.isCancelled?.()) break;
    const assets = await deps.scan(lastScanAt, batchSize);
    if (assets.length === 0) break;

    for (const asset of assets) {
      if (deps.isCancelled?.()) break;
      let stage: FileFailure['stage'] = 'thumbnail';
      try {
        if (await deps.exists(asset.id)) {
          progress.skipped++;
          continue;
        }
        const thumbPath = await deps.makeThumbnail(asset);
        stage = 'hash';
        const dHash = await settle(() => deps.hash?.(thumbPath), '');
        stage = 'size';
        const fileSize = await settle(() => deps.fileSize?.(asset), 0);
        stage = 'database';
        await deps.upsert(rowForAsset(asset, thumbPath, deps.now(), { dHash, fileSize }));
        progress.imported++;
      } catch (e) {
        progress.failed++;
        progress.failures.push({
          fileName: asset.filename,
          reason: describeError(e),
          stage,
        });
      }
    }

    const next = nextLastScanAt(lastScanAt, assets);
    if (next && next !== lastScanAt) {
      lastScanAt = next;
      await deps.setLastScanAt(next);
    }
    deps.onProgress?.({ ...progress });

    if (assets.length < batchSize) break;
  }

  return { ...progress, lastScanAt };
}
