/**
 * Manual "pick screenshots" fallback (FR-2.5) — wired to the real modules.
 *
 * Opens the system document picker (expo-document-picker, multi-select,
 * images only) and runs the picked files through the same import pipeline
 * as the automatic scan: ~300px thumbnail in the app sandbox, 64-bit dHash,
 * SQLite upsert. Picked documents are NOT photo-library assets, so assetId
 * is null; dedup uses the deterministic pickedShotId.
 *
 * Per-file failures are collected and pushed to scanEvents so the Library
 * can show a dismissible list; successful files still import.
 *
 * Privacy: picked URIs are read locally for thumbnailing only; nothing is
 * sent to the network from here.
 */
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { getShotById, initDb, upsertShot } from '@/src/db';
import { runSmartSortingOnce } from '@/src/features/classify/smartSorting';
import { syncRemindersOnce } from '@/src/features/notifications/native';

import { getScanState, setScanState } from './scanEvents';
import { runManualImport, type ManualImportResult } from './runManualImport';
import { computeDHash, createThumbnail, thumbUri } from './thumbnail';
import type { PickedDocument } from './pickedAssets';

interface PickerOutput {
  canceled: boolean;
  assets?: {
    uri: string;
    name?: string | null;
    size?: number | null;
    lastModified?: number | null;
  }[];
}

/** Present the multi-image picker. Returns picked documents, or null if cancelled. */
async function chooseDocuments(): Promise<PickedDocument[] | null> {
  const res = (await DocumentPicker.getDocumentAsync({
    multiple: true,
    type: 'image/*',
    copyToCacheDirectory: true,
  })) as PickerOutput;
  if (res.canceled || !res.assets || res.assets.length === 0) return null;
  return res.assets.map((a) => ({
    uri: a.uri,
    name: a.name ?? null,
    size: a.size ?? null,
    mtime: a.lastModified ?? null,
  }));
}

/** Original file size in bytes (0 when the file is not readable). */
function pickedFileSize(doc: PickedDocument): Promise<number> {
  try {
    return Promise.resolve(new File(doc.uri).size ?? 0);
  } catch {
    return Promise.resolve(0);
  }
}

/**
 * Open the picker and import whatever the user chose. Resolves with the
 * result, or null when the picker was cancelled / unsupported (web).
 */
export async function pickAndImportScreenshots(): Promise<ManualImportResult | null> {
  if (Platform.OS === 'web') return null;

  const docs = await chooseDocuments();
  if (!docs) return null;

  await initDb();
  setScanState({ needsFallback: false });

  const result = await runManualImport(
    {
      exists: async (shotId) => (await getShotById(shotId)) !== null,
      makeThumbnail: (asset) => createThumbnail(`picked_${asset.id}`, asset.uri),
      hash: (thumbPath) => computeDHash(thumbUri(thumbPath)),
      fileSize: pickedFileSize,
      upsert: (row) =>
        upsertShot({
          id: row.id,
          // Picked documents are not photo-library assets: no assetId.
          assetId: undefined,
          fileName: row.fileName,
          fileSize: row.fileSize,
          width: row.width,
          height: row.height,
          takenAt: row.takenAt,
          ingestedAt: row.ingestedAt,
          thumbPath: row.thumbPath,
          dHash: row.dHash,
          ocrStatus: 'pending',
          classifyStatus: 'pending',
          status: 'active',
        }),
      now: () => new Date(),
      onProgress: (p) => {
        setScanState({
          imported: p.imported,
          failures: [...p.failures],
          version: getScanState().version + 1,
        });
      },
    },
    docs
  );

  // Same post-import passes as the automatic scan (no-ops when idle).
  await runSmartSortingOnce();
  await syncRemindersOnce();
  setScanState({ version: getScanState().version + 1 });
  return result;
}
