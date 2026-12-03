/**
 * Manual import pipeline (FR-2.5): picked documents → thumbnail → dHash →
 * SQLite upsert, with per-file failure collection (never silently dropped).
 *
 * Same shape as runScan but for documents chosen with the system picker:
 * no assetId, no lastScanAt cursor. Dependencies are injected so this is
 * unit-testable without native modules (startScan/manualPick wire the real
 * expo-image-manipulator / expo-sqlite deps).
 */
import { describeError, type FileFailure } from './importErrors';
import {
  dedupePicked,
  isImageDocument,
  pickedCreationTime,
  pickedFileName,
  pickedShotId,
  toPickedAsset,
  type PickedAsset,
  type PickedDocument,
} from './pickedAssets';

export interface ManualImportRow {
  id: string;
  /** Picked documents are not photo-library assets. */
  assetId: null;
  fileName: string;
  fileSize: number;
  width: number;
  height: number;
  takenAt: string;
  ingestedAt: string;
  thumbPath: string;
  /** 64-bit dHash, or '' when hashing failed (backfilled later). */
  dHash?: string;
}

export interface ManualImportDeps {
  /** Whether a shot for this source already exists (by picked shot id). */
  exists(shotId: string): Promise<boolean>;
  makeThumbnail(asset: PickedAsset): Promise<string>;
  /** dHash of the thumbnail; failures never fail the import. */
  hash?(thumbPath: string): Promise<string>;
  /** Original file size in bytes; failures store 0. */
  fileSize?(doc: PickedDocument): Promise<number>;
  upsert(row: ManualImportRow): Promise<void>;
  now(): Date;
  /** Called after each file so the UI can refresh. */
  onProgress?(progress: ManualImportProgress): void;
  isCancelled?(): boolean;
}

export interface ManualImportProgress {
  imported: number;
  skipped: number;
  failures: FileFailure[];
}

export interface ManualImportResult extends ManualImportProgress {
  /** Documents rejected before import (not images / duplicates). */
  rejected: number;
}

/** Build the row stored for one picked document. */
export function rowForPickedDocument(
  doc: PickedDocument,
  thumbPath: string,
  now: Date,
  extras: { dHash?: string; fileSize?: number; width?: number; height?: number } = {}
): ManualImportRow {
  return {
    id: pickedShotId(doc.uri),
    assetId: null,
    fileName: pickedFileName(doc),
    fileSize: extras.fileSize ?? doc.size ?? 0,
    width: extras.width ?? 0,
    height: extras.height ?? 0,
    takenAt: new Date(pickedCreationTime(doc, now.getTime())).toISOString(),
    ingestedAt: now.toISOString(),
    thumbPath,
    dHash: extras.dHash ?? '',
  };
}

/** Run an optional step; any failure or missing step yields the fallback. */
async function settle<T>(fn: (() => Promise<T> | undefined) | undefined, fallback: T): Promise<T> {
  if (!fn) return fallback;
  try {
    return (await fn()) ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * Import picked documents. Non-image documents and duplicate URIs are
 * rejected; already-imported sources are skipped; per-file failures are
 * collected with fileName + reason and never abort the remaining files.
 */
export async function runManualImport(
  deps: ManualImportDeps,
  docs: PickedDocument[]
): Promise<ManualImportResult> {
  const unique = dedupePicked(docs);
  const images = unique.filter(isImageDocument);
  const progress: ManualImportProgress = { imported: 0, skipped: 0, failures: [] };

  for (const doc of images) {
    if (deps.isCancelled?.()) break;
    const shotId = pickedShotId(doc.uri);
    const fileName = pickedFileName(doc);
    try {
      if (await deps.exists(shotId)) {
        progress.skipped++;
        continue;
      }
      const asset = toPickedAsset(doc, deps.now().getTime());
      const thumbPath = await deps.makeThumbnail(asset);
      const dHash = await settle(() => deps.hash?.(thumbPath), '');
      const fileSize = await settle(() => deps.fileSize?.(doc), doc.size ?? 0);
      await deps.upsert(rowForPickedDocument(doc, thumbPath, deps.now(), { dHash, fileSize }));
      progress.imported++;
    } catch (e) {
      progress.failures.push({ fileName, reason: describeError(e), stage: 'thumbnail' });
    }
    deps.onProgress?.({ ...progress, failures: [...progress.failures] });
  }

  return { ...progress, rejected: unique.length - images.length };
}
