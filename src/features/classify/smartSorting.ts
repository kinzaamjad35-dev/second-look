/**
 * Smart sorting wiring (task 13): real SQLite, expo-image-manipulator,
 * expo-media-library and fetch plugged into runSmartSorting.
 *
 * Only runs when the user turned Smart sorting ON after seeing the privacy
 * notice AND the API URL is configured. Otherwise nothing leaves the device.
 */
import * as MediaLibrary from 'expo-media-library/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

import { applyShotPatch, getAllShots, getSettings, initDb, updateSettings } from '@/src/db';
import { getScanState, setScanState } from '@/src/features/import/scanEvents';

import * as classifyClient from './client';
import { apiBaseUrl, classifyRemote } from './client';
import { JPEG_QUALITY, MAX_EDGE, selectPending, targetSize } from './payload';
import { runSmartSorting, type SortResult } from './runner';

let inFlight: Promise<SortResult | null> | null = null;

/** Downscale the original to a <=1024px JPEG (quality 0.6) and return its URI. */
async function prepareImage(shot: {
  assetId?: string;
  width: number;
  height: number;
}): Promise<string> {
  if (!shot.assetId) throw new Error('no asset id');
  const info = await MediaLibrary.getAssetInfoAsync(shot.assetId);
  const source = info.localUri ?? info.uri;
  const context = ImageManipulator.manipulate(source);
  const target = targetSize(info.width || shot.width, info.height || shot.height);
  if (target)
    context.resize(target.width >= target.height ? { width: MAX_EDGE } : { height: MAX_EDGE });
  const image = await context.renderAsync();
  const out = await image.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG });
  return out.uri;
}

export type SmartSortingStatus =
  'off' | 'not-configured' | 'idle' | 'running' | 'done' | 'rate-limited' | 'offline-or-error';

/** Shots tried this app session (sorted or failed), so failures are not retried in a loop. */
/** Batches of 4 sent at the same time (6 parallel tested fine against the API). */
const PARALLEL_BATCHES = 10;

const attempted = new Set<string>();
let sessionDone = 0;
let cancelRequested = false;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function listUntried() {
  return (await getAllShots()).filter((s) => !attempted.has(s.id));
}

/** Publish done / left counts for the progress card. Never throws. */
async function publishProgress(): Promise<number> {
  try {
    const left = selectPending(await listUntried(), Number.MAX_SAFE_INTEGER).length;
    setScanState({ smartDone: sessionDone, smartLeft: left, version: getScanState().version + 1 });
    return left;
  } catch {
    return 0;
  }
}

/** Ask the running pass to stop after the current batch (Pause). */
export function stopSmartSorting(): void {
  cancelRequested = true;
}

/** Turn AI sorting on (consent given on the onboarding screen). Never throws. */
export async function enableAiSorting(): Promise<void> {
  try {
    await initDb();
    await updateSettings({ smartSortingEnabled: true, smartSortingNoticeSeen: true });
  } catch {
    // ignore
  }
}

/**
 * Run Smart sorting until nothing is left (or join the running pass).
 * Busy / offline: waits and retries a few times before giving up. Never throws.
 */
export function runSmartSortingOnce(): Promise<SortResult | null> {
  if (Platform.OS === 'web') return Promise.resolve(null);
  if (inFlight) return inFlight;
  cancelRequested = false;

  inFlight = (async () => {
    try {
      await initDb();
      const settings = await getSettings();
      if (!settings.smartSortingEnabled || !settings.smartSortingNoticeSeen) {
        setScanState({ smartStatus: 'off' });
        return null;
      }
      const base = apiBaseUrl();
      if (!base) {
        setScanState({ smartStatus: 'not-configured' });
        return null;
      }
      setScanState({ smartStatus: 'running', smartDetail: undefined });
      await publishProgress();

      let last: SortResult | null = null;
      let retries = 0;
      for (let round = 0; round < 200; round++) {
        if (cancelRequested) break;
        const result = await runSmartSorting({
          listShots: listUntried,
          prepare: prepareImage,
          classify: (uris) => classifyRemote(base, uris),
          save: async (id, patch) => {
            attempted.add(id);
            sessionDone++;
            await applyShotPatch(id, patch);
          },
          isCancelled: () => cancelRequested,
          onBatchSaved: () => {
            void publishProgress();
          },
        }, 100, PARALLEL_BATCHES);
        last = result;
        if (result.stoppedBy === 'rate-limited' || result.stoppedBy === 'error') {
          if (retries >= 5) break;
          retries++;
          setScanState({
            smartDetail: result.stoppedBy === 'error' ? classifyClient.lastClassifyError : undefined,
          });
          await sleep(result.stoppedBy === 'rate-limited' ? 20000 : 5000);
          continue;
        }
        retries = 0;
        if (result.stoppedBy === 'cancelled' || result.eligible === 0) break;
      }
      const left = await publishProgress();
      setScanState({
        smartStatus: cancelRequested
          ? 'idle'
          : left === 0
            ? 'done'
            : last?.stoppedBy === 'rate-limited'
              ? 'rate-limited'
              : 'offline-or-error',
        smartDetail:
          !cancelRequested && left > 0 && last?.stoppedBy === 'error'
            ? classifyClient.lastClassifyError
            : undefined,
        version: getScanState().version + 1,
      });
      return last;
    } catch (e) {
      setScanState({
        smartStatus: 'offline-or-error',
        smartDetail: e instanceof Error ? e.message : String(e),
      });
      return null;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
