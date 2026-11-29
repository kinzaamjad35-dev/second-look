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

import { applyShotPatch, getAllShots, getSettings, initDb } from '@/src/db';
import { getScanState, setScanState } from '@/src/features/import/scanEvents';

import { apiBaseUrl, classifyRemote } from './client';
import { JPEG_QUALITY, MAX_EDGE, targetSize } from './payload';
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

/** Run one Smart sorting pass (or join the running one). Never throws. */
export function runSmartSortingOnce(): Promise<SortResult | null> {
  if (Platform.OS === 'web') return Promise.resolve(null);
  if (inFlight) return inFlight;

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
      setScanState({ smartStatus: 'running' });
      const result = await runSmartSorting({
        listShots: getAllShots,
        prepare: prepareImage,
        classify: (uris) => classifyRemote(base, uris),
        save: applyShotPatch,
        onBatchSaved: () => setScanState({ version: getScanState().version + 1 }),
      });
      setScanState({
        smartStatus:
          result.stoppedBy === 'rate-limited'
            ? 'rate-limited'
            : result.stoppedBy === 'error'
              ? 'offline-or-error'
              : 'done',
        version: getScanState().version + 1,
      });
      return result;
    } catch {
      setScanState({ smartStatus: 'offline-or-error' });
      return null;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
