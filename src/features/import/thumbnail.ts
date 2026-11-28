/**
 * ~300px JPEG thumbnail in the app's document directory (FR-2.3).
 * The original stays in the photo library; only this small copy is stored.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { thumbFileNameForAsset } from './screenshotDetection';
import { resolveThumbUri, storedThumbPath } from './thumbPaths';
import { dHashFromJpeg } from '@/src/features/rules/duplicates';

export const THUMB_WIDTH = 300;

function thumbsDir(): Directory {
  const dir = new Directory(Paths.document, 'thumbs');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Resolve a stored (relative or legacy absolute) thumbPath to a loadable URI. */
export function thumbUri(stored: string): string {
  return resolveThumbUri(stored, Paths.document.uri);
}

/**
 * Create (or replace) the thumbnail for an asset and return the path to store
 * in SQLite (relative to the document directory; see thumbPaths.ts).
 */
export async function createThumbnail(assetId: string, sourceUri: string): Promise<string> {
  const context = ImageManipulator.manipulate(sourceUri);
  context.resize({ width: THUMB_WIDTH });
  const image = await context.renderAsync();
  const result = await image.saveAsync({ compress: 0.7, format: SaveFormat.JPEG });

  const target = new File(thumbsDir(), thumbFileNameForAsset(assetId));
  // Only ever replaces our own previous thumbnail for the same asset.
  if (target.exists) target.delete();
  new File(result.uri).moveSync(target);
  return storedThumbPath(thumbFileNameForAsset(assetId));
}

/** Decode base64 to bytes without relying on Buffer. */
function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * 64-bit dHash (FR-2.4) of an image on disk: shrink to 9x8, then hash the
 * greyscale. Reads the small stored thumbnail, never the original.
 */
export async function computeDHash(uri: string): Promise<string> {
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width: 9, height: 8 });
  const image = await context.renderAsync();
  const result = await image.saveAsync({ compress: 1, format: SaveFormat.JPEG, base64: true });
  if (!result.base64) throw new Error('no base64 from image manipulator');
  return dHashFromJpeg(base64ToBytes(result.base64));
}
