/**
 * Search (FR-5) — pure, in-memory ranked search over a shot list.
 *
 * Chosen over SQLite FTS5 so it works identically on native and web, needs no
 * index syncing with the `shots` table, and stays well under a second for
 * ~1,000 shots. No React / Expo imports.
 *
 * Matching per query token, against each word of each field:
 *   exact word > prefix > substring > fuzzy (edit distance 1–2).
 * Every query token must match somewhere (AND). Words are found with a Unicode
 * letter/number regex on the ORIGINAL text, so highlight ranges are always
 * valid offsets into the field text (English and Roman Urdu alike).
 */
import type { Shot } from '../library/types';

export type SearchField = 'title' | 'reason' | 'place' | 'price' | 'url' | 'text';

/** Half-open [start, end) character range inside a field's text. */
export interface Range {
  start: number;
  end: number;
}

export interface FieldMatch {
  field: SearchField;
  /** Text to show (OCR text is clipped around the first match). */
  text: string;
  /** Sorted, non-overlapping, within [0, text.length]. */
  ranges: Range[];
  clippedStart: boolean;
  clippedEnd: boolean;
}

export interface SearchHit<T extends SearchableShot = Shot> {
  shot: T;
  score: number;
  /** Why it matched: one entry per field that contained a query term. */
  matches: FieldMatch[];
}

export type SearchableShot = Pick<
  Shot,
  'id' | 'takenAt' | 'title' | 'reason' | 'place' | 'prices' | 'aiPrice' | 'urls' | 'ocrText'
>;

const FIELD_WEIGHT: Record<SearchField, number> = {
  title: 3,
  reason: 2,
  place: 2,
  price: 1.5,
  url: 1,
  text: 1,
};

const MAX_QUERY_TOKENS = 8;
const MAX_FIELD_CHARS = 6000;
const SNIPPET_CHARS = 120;
const WORD_RE = /[\p{L}\p{N}]+/gu;
const MARKS_RE = /\p{M}/gu;

interface Word {
  start: number;
  end: number;
  norm: string;
}

interface PreparedField {
  field: SearchField;
  text: string;
  words: Word[];
}

interface PreparedDoc<T extends SearchableShot> {
  shot: T;
  fields: PreparedField[];
}

export interface SearchIndex<T extends SearchableShot = Shot> {
  docs: PreparedDoc<T>[];
}

/** Lowercase and strip diacritics for comparison only (never for offsets). */
export function normalizeTerm(s: string): string {
  return s.normalize('NFD').replace(MARKS_RE, '').toLowerCase();
}

export function tokenizeQuery(query: string): string[] {
  const out: string[] = [];
  for (const m of query.matchAll(WORD_RE)) {
    const n = normalizeTerm(m[0]);
    if (n && !out.includes(n)) out.push(n);
    if (out.length >= MAX_QUERY_TOKENS) break;
  }
  return out;
}

function wordsOf(text: string): Word[] {
  const words: Word[] = [];
  for (const m of text.matchAll(WORD_RE)) {
    const start = m.index ?? 0;
    words.push({ start, end: start + m[0].length, norm: normalizeTerm(m[0]) });
  }
  return words;
}

function prepField(field: SearchField, raw: string | undefined): PreparedField | null {
  if (!raw) return null;
  const text = raw.length > MAX_FIELD_CHARS ? raw.slice(0, MAX_FIELD_CHARS) : raw;
  return { field, text, words: wordsOf(text) };
}

function priceText(p: { amount: number; currency: string }): string {
  return `${p.currency} ${p.amount}`;
}

function prepare<T extends SearchableShot>(shot: T): PreparedDoc<T> {
  const prices = [...(shot.prices ?? []), ...(shot.aiPrice ? [shot.aiPrice] : [])];
  const candidates = [
    prepField('title', shot.title),
    prepField('reason', shot.reason),
    prepField('place', shot.place ? `${shot.place.name} ${shot.place.address}` : undefined),
    prepField('price', prices.length ? prices.map(priceText).join(' · ') : undefined),
    prepField('url', (shot.urls ?? []).join(' ')),
    prepField('text', shot.ocrText),
  ];
  return { shot, fields: candidates.filter((f): f is PreparedField => f !== null) };
}

export function buildSearchIndex<T extends SearchableShot>(shots: readonly T[]): SearchIndex<T> {
  return { docs: shots.map(prepare) };
}

/** Levenshtein distance, giving up (returning max + 1) once it exceeds `max`. */
export function boundedEditDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/** Score of a query token against one word; 0 = no match. */
function wordScore(token: string, word: string): number {
  if (word === token) return 3;
  if (word.startsWith(token)) return 2;
  if (token.length >= 3 && word.includes(token)) return 1.2;
  if (token.length >= 4) {
    const max = token.length >= 8 ? 2 : 1;
    if (boundedEditDistance(token, word, max) <= max) return 1;
  }
  return 0;
}

/** Sort, clamp to [0, length] and merge overlapping/adjacent ranges. */
export function normalizeRanges(ranges: readonly Range[], length: number): Range[] {
  const clamped = ranges
    .map((r) => ({
      start: Math.max(0, Math.min(length, Math.floor(r.start))),
      end: Math.max(0, Math.min(length, Math.floor(r.end))),
    }))
    .filter((r) => r.end > r.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Range[] = [];
  for (const r of clamped) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

/** Split text into alternating plain / highlighted segments. */
export function splitHighlights(
  text: string,
  ranges: readonly Range[]
): { text: string; match: boolean }[] {
  const parts: { text: string; match: boolean }[] = [];
  let pos = 0;
  for (const r of normalizeRanges(ranges, text.length)) {
    if (r.start > pos) parts.push({ text: text.slice(pos, r.start), match: false });
    parts.push({ text: text.slice(r.start, r.end), match: true });
    pos = r.end;
  }
  if (pos < text.length) parts.push({ text: text.slice(pos), match: false });
  return parts;
}

function clip(field: PreparedField, ranges: Range[]): FieldMatch {
  const text = field.text;
  if (text.length <= SNIPPET_CHARS) {
    return { field: field.field, text, ranges, clippedStart: false, clippedEnd: false };
  }
  const start = Math.max(0, ranges[0].start - 30);
  const end = Math.min(text.length, start + SNIPPET_CHARS);
  const shifted = ranges
    .filter((r) => r.start >= start && r.end <= end)
    .map((r) => ({ start: r.start - start, end: r.end - start }));
  return {
    field: field.field,
    text: text.slice(start, end),
    ranges: shifted,
    clippedStart: start > 0,
    clippedEnd: end < text.length,
  };
}

function scoreDoc<T extends SearchableShot>(
  doc: PreparedDoc<T>,
  tokens: string[]
): SearchHit<T> | null {
  let total = 0;
  const rangesByField = new Map<PreparedField, Range[]>();
  for (const token of tokens) {
    let best = 0;
    for (const f of doc.fields) {
      let fieldBest = 0;
      for (const w of f.words) {
        const s = wordScore(token, w.norm);
        if (s === 0) continue;
        if (s > fieldBest) fieldBest = s;
        const list = rangesByField.get(f) ?? [];
        list.push({ start: w.start, end: w.end });
        rangesByField.set(f, list);
      }
      best = Math.max(best, fieldBest * FIELD_WEIGHT[f.field]);
    }
    if (best === 0) return null; // AND semantics
    total += best;
  }
  const matches: FieldMatch[] = [];
  for (const f of doc.fields) {
    const raw = rangesByField.get(f);
    if (!raw) continue;
    const ranges = normalizeRanges(raw, f.text.length);
    if (ranges.length) matches.push(clip(f, ranges));
  }
  return { shot: doc.shot, score: total, matches };
}

export function searchIndex<T extends SearchableShot>(
  index: SearchIndex<T>,
  query: string,
  limit = 100
): SearchHit<T>[] {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return [];
  const hits: SearchHit<T>[] = [];
  for (const doc of index.docs) {
    const hit = scoreDoc(doc, tokens);
    if (hit) hits.push(hit);
  }
  hits.sort(
    (a, b) =>
      b.score - a.score ||
      b.shot.takenAt.localeCompare(a.shot.takenAt) ||
      a.shot.id.localeCompare(b.shot.id)
  );
  return hits.slice(0, Math.max(0, limit));
}

/** Convenience: build an index and search once. */
export function searchShots<T extends SearchableShot>(
  shots: readonly T[],
  query: string,
  limit = 100
): SearchHit<T>[] {
  return searchIndex(buildSearchIndex(shots), query, limit);
}
