/**
 * Library grouping (FR-3 / task 8). Pure: no React, no native modules.
 *
 * Two views over the same shots:
 *  - "category": one section per category (Deals, Events, ...), plus a
 *    "Not sorted yet" section for shots Smart sorting hasn't filed.
 *  - "date": Today / This week / This month / Earlier.
 * Inside every section the newest shot comes first.
 */
import type { Shot } from './types';

export type GroupMode = 'category' | 'date';
export type Category = NonNullable<Shot['category']>;

export const CATEGORY_ORDER: Category[] = [
  'deal',
  'event',
  'place',
  'recipe',
  'receipt',
  'note',
  'junk',
];

export const CATEGORY_TITLE: Record<Category, string> = {
  deal: 'Deals',
  event: 'Events',
  place: 'Places',
  recipe: 'Recipes',
  receipt: 'Receipts',
  note: 'Notes',
  junk: 'Junk',
};

export const UNSORTED_KEY = 'unsorted';
export const UNSORTED_TITLE = 'Not sorted yet';

export interface LibrarySection {
  key: string;
  title: string;
  shots: Shot[];
}

export type LibraryListItem =
  | { type: 'header'; key: string; title: string; count: number }
  | { type: 'row'; key: string; shots: Shot[] };

const newestFirst = (a: Shot, b: Shot) =>
  a.takenAt < b.takenAt ? 1 : a.takenAt > b.takenAt ? -1 : a.id < b.id ? -1 : 1;

/** True if at least one shot has been given a category. */
export function hasAnyCategory(shots: Shot[]): boolean {
  return shots.some((s) => s.category !== undefined);
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

type DateBucket = 'today' | 'week' | 'month' | 'earlier';
const DATE_BUCKETS: Array<{ key: DateBucket; title: string }> = [
  { key: 'today', title: 'Today' },
  { key: 'week', title: 'This week' },
  { key: 'month', title: 'This month' },
  { key: 'earlier', title: 'Earlier' },
];

export function dateBucket(takenAt: string, now: Date): DateBucket {
  const t = Date.parse(takenAt);
  if (Number.isNaN(t)) return 'earlier';
  const today = startOfDay(now);
  const day = 24 * 60 * 60 * 1000;
  if (t >= today) return 'today'; // also future-dated (clock skew)
  if (t >= today - 6 * day) return 'week';
  if (t >= today - 29 * day) return 'month';
  return 'earlier';
}

export function groupShots(
  shots: Shot[],
  mode: GroupMode,
  now: Date = new Date()
): LibrarySection[] {
  const sorted = [...shots].sort(newestFirst);

  if (mode === 'category') {
    const sections: LibrarySection[] = CATEGORY_ORDER.map((c) => ({
      key: c,
      title: CATEGORY_TITLE[c],
      shots: sorted.filter((s) => s.category === c),
    }));
    sections.push({
      key: UNSORTED_KEY,
      title: UNSORTED_TITLE,
      shots: sorted.filter((s) => s.category === undefined),
    });
    return sections.filter((s) => s.shots.length > 0);
  }

  return DATE_BUCKETS.map((b) => ({
    key: b.key,
    title: b.title,
    shots: sorted.filter((s) => dateBucket(s.takenAt, now) === b.key),
  })).filter((s) => s.shots.length > 0);
}

/** Flatten sections into header + fixed-width rows for a single FlatList. */
export function toListItems(sections: LibrarySection[], columns: number): LibraryListItem[] {
  const items: LibraryListItem[] = [];
  for (const section of sections) {
    items.push({
      type: 'header',
      key: `h-${section.key}`,
      title: section.title,
      count: section.shots.length,
    });
    for (let i = 0; i < section.shots.length; i += columns) {
      const rowShots = section.shots.slice(i, i + columns);
      items.push({ type: 'row', key: `r-${section.key}-${rowShots[0].id}`, shots: rowShots });
    }
  }
  return items;
}
