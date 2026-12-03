/**
 * Screenshot scan entry point (FR-2). Wires runScan to the real modules.
 *
 * Called on grant (onboarding), on cold start and on foreground return
 * (root layout), and on pull-to-refresh. Only one scan runs at a time.
 *
 * Privacy: images are read and thumbnailed on device only.
 */
import * as MediaLibrary from 'expo-media-library/legacy';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import {
  getSettings,
  getShotHashRows,
  initDb,
  shotExistsByAssetId,
  updateLastScanAt,
  updateShotDuplicate,
  updateShotFileSize,
  updateShotHash,
  upsertShot,
} from '@/src/db';

import { runSmartSortingOnce } from '@/src/features/classify/smartSorting';
import { syncRemindersOnce } from '@/src/features/notifications/native';

import { backfillAndMarkDuplicates } from './dedupe';

import { shouldOfferManualPickup } from './manualFallback';
import { hasScreenshotAlbum, scanScreenshots } from './mediaLibrary';
import type { ScanPlatform } from './screenshotDetection';
import { runScan, type ScanResult } from './runScan';
import { getScanState, setScanState } from './scanEvents';
import { computeDHash, createThumbnail, thumbUri } from './thumbnail';

/** Original file size in bytes (0 if the OS will not let us read it). */
async function fileSizeForAsset(assetId: string): Promise<number> {
  const info = await MediaLibrary.getAssetInfoAsync(assetId);
  if (!info.localUri) return 0;
  return new File(info.localUri).size ?? 0;
}

export type ScanOptions = {
  /** If true, run a full rescan; otherwise import only assets newer than lastScanAt. */
  full?: boolean;
};

let inFlight: Promise<ScanResult | null> | null = null;

/** Scan platform for the fallback decision (mirrors mediaLibrary's). */
function currentPlatform(): ScanPlatform {
  if (Platform.OS === 'ios' || Platform.OS === 'android') return Platform.OS;
  return 'web';
}

/** Run a scan (or join the one already running). Never throws. */
export function runScanOnce(options?: ScanOptions): Promise<ScanResult | null> {
  if (Platform.OS === 'web') return Promise.resolve(null);
  if (inFlight) return inFlight;

  let cancelled = false;
  cancelCurrent = () => {
    cancelled = true;
  };

  setScanState({ running: true, lastError: undefined });
  inFlight = (async () => {
    try {
      await initDb();
      const result = await runScan(
        {
          getLastScanAt: async () => (await getSettings()).lastScanAt,
          setLastScanAt: updateLastScanAt,
          scan: scanScreenshots,
          exists: shotExistsByAssetId,
          makeThumbnail: (asset) => createThumbnail(asset.id, asset.uri),
          hash: (thumbPath) => computeDHash(thumbUri(thumbPath)),
          fileSize: (asset) => fileSizeForAsset(asset.id),
          upsert: (row) =>
            upsertShot({
              ...row,
              ocrStatus: 'pending',
              classifyStatus: 'pending',
              status: 'active',
            }),
          now: () => new Date(),
          onProgress: (p) => {
            setScanState({
              imported: p.imported,
              failed: p.failed,
              failures: [...p.failures],
              version: getScanState().version + 1,
            });
            // Start sorting while the import is still going (joins the running pass).
            void runSmartSortingOnce();
          },
          isCancelled: () => cancelled,
        },
        { full: options?.full }
      );
      // Hash older shots, fill sizes, mark near-duplicates (never throws).
      try {
        await backfillAndMarkDuplicates({
          listRows: getShotHashRows,
          computeHash: (thumbPath) => computeDHash(thumbUri(thumbPath)),
          saveHash: updateShotHash,
          fileSizeFor: fileSizeForAsset,
          saveFileSize: updateShotFileSize,
          saveMark: updateShotDuplicate,
          isCancelled: () => cancelled,
        });
      } catch {
        // Duplicate marking is best-effort; the import itself already succeeded.
      }
      // Opt-in AI sorting (no-op unless the user enabled it and the API is configured).
      await runSmartSortingOnce();
      // Keep reminders in step with the library (also cancels for done/buried).
      await syncRemindersOnce();
      // FR-2.5: offer the manual picker when the scan found nothing and the
      // library is still empty (e.g. Android devices with no album detected).
      const libraryCount = (await getShotHashRows()).length;
      const albumFound = await hasScreenshotAlbum().catch(() => null);
      const needsFallback =
        result.imported + result.skipped + result.failed === 0 &&
        libraryCount === 0 &&
        shouldOfferManualPickup({
          platform: currentPlatform(),
          albumFound,
          assetsFound: 0,
          libraryCount,
        });
      if (!needsFallback) setScanState({ needsFallback: false });
      else setScanState({ needsFallback: true, version: getScanState().version + 1 });
      if (result.failures.length > 0) {
        setScanState({
          failures: [...result.failures],
          version: getScanState().version + 1,
        });
      }
      return result;
    } catch (e) {
      setScanState({ lastError: e instanceof Error ? e.message : String(e) });
      return null;
    } finally {
      inFlight = null;
      setScanState({ running: false, version: getScanState().version + 1 });
    }
  })();
  return inFlight;
}

let cancelCurrent: () => void = () => {};

/**
 * Start (or join) the import pipeline in the background.
 * Returns a cancel function (stops after the current file).
 */
export function startScan(options?: ScanOptions): () => void {
  void runScanOnce(options);
  return () => cancelCurrent();
}
