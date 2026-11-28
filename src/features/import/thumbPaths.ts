/**
 * Thumbnail path helpers. Pure (no Expo imports).
 *
 * iOS can change the app's container path (app update, reinstall, restore), so
 * an absolute file:// URI saved in SQLite can go stale. We store a path
 * relative to the document directory (`thumbs/<file>.jpg`) and resolve it
 * against the current document directory when reading. Rows saved by older
 * builds (absolute URIs) are re-based the same way.
 */
export const THUMBS_DIR_NAME = 'thumbs';

/** Relative path stored in SQLite for a thumbnail file name. */
export function storedThumbPath(fileName: string): string {
  return `${THUMBS_DIR_NAME}/${fileName}`;
}

const REMOTE_SCHEME = /^(https?|data|ph|asset|content):/i;

/**
 * Turn a stored thumbPath into a loadable URI.
 * Remote/demo URLs pass through; `thumbs/x.jpg` and old absolute
 * `file:///…/thumbs/x.jpg` are resolved against `documentUri`.
 */
export function resolveThumbUri(stored: string, documentUri: string): string {
  if (!stored || REMOTE_SCHEME.test(stored)) return stored;
  const match = /(?:^|\/)thumbs\/([^/]+)$/.exec(stored);
  if (!match) return stored;
  const base = documentUri.endsWith('/') ? documentUri : `${documentUri}/`;
  return `${base}${THUMBS_DIR_NAME}/${match[1]}`;
}
