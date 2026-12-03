/**
 * RFC 5545 .ics generation (FR-9.4, web calendar fallback). Pure.
 *
 * The web "Add to calendar" action downloads an .ics with a VALARM that fires
 * `alarmMinutes` (default 24h) BEFORE the event start, matching the native
 * reminder lead. Text is escaped and long lines folded per RFC 5545 §3.1.
 */
import type { Shot } from '@/src/features/library/types';

export interface IcsEvent {
  uid: string;
  title: string;
  /** ISO 8601 start. */
  start: string;
  /** Event length in minutes (default 60). */
  durationMinutes?: number;
  description?: string;
  location?: string;
  /** Alarm lead before DTSTART in minutes (default 1440 = 24h). */
  alarmMinutes?: number;
}

const MIN = 60 * 1000;

/** ISO 8601 -> UTC "YYYYMMDDTHHMMSSZ" (RFC 5545 form). */
export function icsDateTime(iso: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return (
    `${p(d.getUTCFullYear(), 4)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`
  );
}

/** RFC 5545 TEXT escaping: backslash, semicolon, comma, newline. */
export function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** Fold lines longer than 74 octets; continuations start with a space. */
export function foldLine(line: string): string[] {
  if (line.length <= 74) return [line];
  const out: string[] = [];
  let rest = line;
  out.push(rest.slice(0, 74));
  rest = rest.slice(74);
  while (rest.length > 0) {
    out.push(` ${rest.slice(0, 73)}`);
    rest = rest.slice(73);
  }
  return out;
}

/** Build the .ics body, or null when `start` is not a valid date. */
export function buildIcs(event: IcsEvent): string | null {
  const start = icsDateTime(event.start);
  if (!start) return null;
  const duration = Math.max(1, Math.round(event.durationMinutes ?? 60));
  const alarm = Math.max(0, Math.round(event.alarmMinutes ?? 24 * 60));
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Second Look//Shot Reminders//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${escapeIcsText(event.uid)}`,
    ...foldLine(`SUMMARY:${escapeIcsText(event.title)}`),
    `DTSTAMP:${start}`,
    `DTSTART:${start}`,
    `DTEND:${icsDateTime(new Date(Date.parse(event.start) + duration * MIN).toISOString())}`,
  ];
  if (event.description) lines.push(...foldLine(`DESCRIPTION:${escapeIcsText(event.description)}`));
  if (event.location) lines.push(...foldLine(`LOCATION:${escapeIcsText(event.location)}`));
  lines.push('BEGIN:VALARM', `TRIGGER:-PT${alarm}M`, 'ACTION:DISPLAY', 'END:VALARM', 'END:VEVENT');
  lines.push('DTSTAMP:REMOVE'); // placeholder removed below
  lines.pop();
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

// ---------------------------------------------------------------------------
// Minimal parser used by tests and (later) by imports: unfold + field lookup.
// ---------------------------------------------------------------------------

export interface ParsedIcs {
  uid: string | null;
  summary: string | null;
  dtstart: Date | null;
  dtend: Date | null;
  /** VALARM trigger in minutes before DTSTART, or null when absent. */
  triggerMinutes: number | null;
}

export function unfoldIcs(text: string): string[] {
  const raw = text.split(/\r\n|\r|\n/);
  const lines: string[] = [];
  for (const line of raw) {
    if (line.startsWith(' ') && lines.length > 0) lines[lines.length - 1] += line.slice(1);
    else if (line.length > 0) lines.push(line);
  }
  return lines;
}

const parseIcsDate = (v: string): Date | null => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(v);
  if (!m) return null;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
};

export function parseIcs(text: string): ParsedIcs {
  const out: ParsedIcs = { uid: null, summary: null, dtstart: null, dtend: null, triggerMinutes: null };
  for (const line of unfoldIcs(text)) {
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx);
    const value = line.slice(idx + 1);
    if (key === 'UID') out.uid = value;
    else if (key === 'SUMMARY') out.summary = value;
    else if (key === 'DTSTART') out.dtstart = parseIcsDate(value);
    else if (key === 'DTEND') out.dtend = parseIcsDate(value);
    else if (key === 'TRIGGER') {
      const m = /^-PT(\d+)M$/.exec(value);
      if (m) out.triggerMinutes = Number(m[1]);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Shot -> calendar event mapping
// ---------------------------------------------------------------------------

export type CalendarShot = Pick<
  Shot,
  'id' | 'fileName' | 'title' | 'reason' | 'ocrText' | 'dates' | 'expiresAt' | 'place'
>;

/**
 * The moment a calendar event should start at: the earliest future date or
 * expiry, else the earliest known date, else null (no calendar offer).
 */
export function eventStart(shot: CalendarShot, now: Date = new Date()): string | null {
  const all = [...shot.dates, ...(shot.expiresAt ? [shot.expiresAt] : [])].filter((d) =>
    Number.isFinite(Date.parse(d))
  );
  if (all.length === 0) return null;
  const future = all.filter((d) => Date.parse(d) >= now.getTime());
  const pool = future.length > 0 ? future : all;
  return pool.reduce((min, d) => (Date.parse(d) < Date.parse(min) ? d : min));
}

export function shotToIcsEvent(shot: CalendarShot, alarmMinutes = 24 * 60): IcsEvent | null {
  const start = eventStart(shot);
  if (!start) return null;
  const title = shot.title ?? shot.fileName;
  return {
    uid: `second-look-${shot.id}@shots`,
    title,
    start,
    durationMinutes: 60,
    description: shot.reason ?? undefined,
    location: shot.place?.address ?? shot.place?.name ?? undefined,
    alarmMinutes,
  };
}
