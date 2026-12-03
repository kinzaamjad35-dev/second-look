/**
 * Maps deep link (FR-9.1). Pure.
 * No API key: `https://www.google.com/maps/search/?api=1&query=…`
 */
import type { Shot } from '@/src/features/library/types';

export const MAPS_SEARCH_BASE = 'https://www.google.com/maps/search/?api=1';

/** Build the Maps search URL for any query string. */
export function mapsUrl(query: string): string {
  return `${MAPS_SEARCH_BASE}&query=${encodeURIComponent(query.trim())}`;
}

export type MapsShot = Pick<Shot, 'place' | 'title' | 'fileName'>;

/**
 * The best query for "Open in Maps": an extracted address, then place name,
 * then the shot title, and finally the file name.
 */
export function mapsQuery(shot: MapsShot): string {
  const address = shot.place?.address?.trim();
  if (address) return address;
  const name = shot.place?.name?.trim();
  if (name) return name;
  const title = shot.title?.trim();
  return title && title.length > 0 ? title : shot.fileName;
}
