/**
 * Pure helpers for the manual "pick screenshots" fallback (FR-2.5).
 *
 * Documents picked with expo-document-picker are not media-library assets:
 * they have a local (content:// or file://) URI, an optional name, size and
 * modification time, and NO asset id. These helpers turn them into the
 * MediaAsset-shaped input the import pipeline already consumes, with a
 * deterministic local id so re-picking the same file does not duplicate.
 *
 * Pure module: no React/Expo imports.
 */

export interface PickedDocument {
  /** Local content:// or file:// URI. Never sent to the network. */
  uri: string;
  name?: string | null;
  /** Bytes, when the picker reports it. */
  size?: number | null;
  /** Unix ms modification time, when the picker reports it. */
  mtime?: number | null;
}

/** Shape the import pipeline expects (subset of MediaAsset). */
export interface PickedAsset {
  id: string;
  filename: string;
  uri: string;
  width: number;
  height: number;
  /** Unix ms */
  creationTime: number;
  mediaSubtypes?: string[];
}

/** 32-bit FNV-1a. */
function fnv1a(s: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Deterministic local id for a picked document, derived from its URI.
 * Two rounds with different seeds → 64 bits of hash, base36-encoded.
 */
export function pickedAssetId(uri: string): string {
  const a = fnv1a(uri, 0x811c9dc5);
  const b = fnv1a(uri, 0x01000193);
  return `${a.toString(36)}${b.toString(36).padStart(7, '0')}`;
}

/** Stable SQLite id / dedup key for a picked document. */
export function pickedShotId(uri: string): string {
  return `picked_${pickedAssetId(uri)}`;
}

/** Fallback file name when the picker gives none. */
export function pickedFileName(doc: PickedDocument): string {
  const name = (doc.name ?? '').trim();
  if (name.length > 0) return name;
  const last = doc.uri.split('/').pop() ?? '';
  return last.length > 0 ? last : `picked_${pickedAssetId(doc.uri)}.jpg`;
}

/**
 * Pick a sensible taken-at time: mtime when known, otherwise `nowMs`.
 */
export function pickedCreationTime(doc: PickedDocument, nowMs: number): number {
  return typeof doc.mtime === 'number' && Number.isFinite(doc.mtime) && doc.mtime > 0
    ? doc.mtime
    : nowMs;
}

/** Convert one picked document into an asset-shaped input for the pipeline. */
export function toPickedAsset(doc: PickedDocument, nowMs: number): PickedAsset {
  return {
    id: pickedAssetId(doc.uri),
    filename: pickedFileName(doc),
    uri: doc.uri,
    width: 0,
    height: 0,
    creationTime: pickedCreationTime(doc, nowMs),
    mediaSubtypes: [],
  };
}

/** De-duplicate picked documents by URI, keeping the first of each. */
export function dedupePicked(docs: PickedDocument[]): PickedDocument[] {
  const seen = new Set<string>();
  const out: PickedDocument[] = [];
  for (const d of docs) {
    if (!d.uri || seen.has(d.uri)) continue;
    seen.add(d.uri);
    out.push(d);
  }
  return out;
}

/**
 * Keep only documents that look like images (by file extension or mime type).
 * The picker is launched with type 'image/*', but Android can return stray
 * entries; this is a second line of defence before thumbnailing.
 */
export function isImageDocument(doc: PickedDocument): boolean {
  const IMAGE_EXT = /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i;
  const name = pickedFileName(doc);
  if (IMAGE_EXT.test(name)) return true;
  const uri = doc.uri.toLowerCase();
  if (IMAGE_EXT.test(uri.split('?')[0])) return true;
  return false;
}
