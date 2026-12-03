/**
 * Unit tests for the one-tap actions (FR-9).
 * Property tests live in *.prop.test.ts next to this file.
 */
import { DEMO_SHOTS } from '@/src/features/library/demoShots';
import type { Shot } from '@/src/features/library/types';

import { buildIcs, eventStart, icsDateTime, parseIcs, shotToIcsEvent } from '../ics';
import { copyableText, firstUrl } from '../clipboard';
import { mapsQuery, mapsUrl } from '../maps';
import { changeShotStatus } from '../statusChange';

const shot = (over: Partial<Shot> = {}): Shot => ({
  ...DEMO_SHOTS[0],
  id: 's1',
  status: 'active',
  notificationIds: ['reminder-s1-1'],
  ...over,
});

// ── Maps (FR-9.1) ────────────────────────────────────────────────────────────

describe('mapsUrl / mapsQuery', () => {
  it('builds the keyless Google Maps search URL with an encoded query', () => {
    expect(mapsUrl('Cafe Zouk, Karachi')).toBe(
      'https://www.google.com/maps/search/?api=1&query=Cafe%20Zouk%2C%20Karachi'
    );
  });

  it('trims the query and uses the place address first', () => {
    const s = shot({ place: { name: 'Koel Cafe', address: '9-C Khayaban-e-Shahbaz, Karachi' } });
    expect(mapsQuery(s)).toBe('9-C Khayaban-e-Shahbaz, Karachi');
  });

  it('falls back to place name, then title, then file name', () => {
    expect(mapsQuery(shot({ place: { name: 'Koel Cafe', address: '' } }))).toBe('Koel Cafe');
    expect(mapsQuery(shot({ place: undefined, title: 'Dinner spot' }))).toBe('Dinner spot');
    expect(mapsQuery(shot({ place: undefined, title: undefined }))).toBe(DEMO_SHOTS[0].fileName);
  });
});

// ── Clipboard (FR-9.2) / open link (FR-9.3) ──────────────────────────────────

describe('copyableText / firstUrl', () => {
  it('returns the redacted OCR text', () => {
    const s = shot({ ocrText: 'Your code is 482913. Card 4111 1111 1111 1111.' });
    const text = copyableText(s);
    expect(text).not.toContain('482913');
    expect(text).not.toContain('4111');
    expect(text).toContain('[hidden number]');
  });

  it('falls back to the title when there is no OCR text', () => {
    expect(copyableText(shot({ ocrText: undefined, title: 'Pizza deal' }))).toBe('Pizza deal');
  });

  it('picks the first URL for "Open link"', () => {
    expect(firstUrl(shot({ urls: ['https://a.pk', 'https://b.pk'] }))).toBe('https://a.pk');
    expect(firstUrl(shot({ urls: [] }))).toBeNull();
  });
});

// ── .ics (FR-9.4) ───────────────────────────────────────────────────────────

describe('buildIcs / parseIcs / eventStart', () => {
  it('round-trips a dated shot into a parseable .ics with a VALARM', () => {
    const ics = buildIcs({
      uid: 'second-look-s1@shots',
      title: 'Karachi Food Festival',
      start: '2026-07-12T18:00:00.000Z',
      alarmMinutes: 1440,
    });
    expect(ics).toBeTruthy();
    const p = parseIcs(ics as string);
    expect(p.uid).toBe('second-look-s1@shots');
    expect(p.dtstart?.toISOString()).toBe('2026-07-12T18:00:00.000Z');
    // The alarm fires 24h before the event.
    const alarm = new Date((p.dtstart as Date).getTime() - (p.triggerMinutes as number) * 60000);
    expect(alarm.getTime()).toBe(Date.parse('2026-07-11T18:00:00.000Z'));
  });

  it('escapes commas, semicolons and newlines in text values', () => {
    const ics = buildIcs({
      uid: 'u1',
      title: 'Sale, ends; soon\nreally',
      start: '2026-01-02T03:04:00.000Z',
    });
    const raw = ics?.split('\r\n') ?? [];
    const summary = raw.find((l) => l.startsWith('SUMMARY:')) ?? '';
    expect(summary).toBe('SUMMARY:Sale\\, ends\\; soon\\nreally');
  });

  it('folds long lines to at most 75 characters', () => {
    const ics = buildIcs({
      uid: 'u1',
      title: 'x'.repeat(120),
      start: '2026-01-02T03:04:00.000Z',
    });
    for (const line of ics?.split('\r\n') ?? []) {
      expect(line.length).toBeLessThanOrEqual(75);
    }
  });

  it('returns null for an undated start and formats UTC dates', () => {
    expect(buildIcs({ uid: 'u', title: 't', start: 'not-a-date' })).toBeNull();
    expect(icsDateTime('2026-07-12T18:00:00.000Z')).toBe('20260712T180000Z');
  });

  it('eventStart prefers the earliest future date and nulls when undated', () => {
    const now = new Date('2026-06-01T00:00:00.000Z');
    const s = shot({
      dates: ['2026-05-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z'],
      expiresAt: undefined,
    });
    expect(eventStart(s, now)).toBe('2026-07-01T00:00:00.000Z');
    expect(eventStart(shot({ dates: [], expiresAt: undefined }), now)).toBeNull();
  });

  it('shotToIcsEvent carries reason and place into the event', () => {
    const e = shotToIcsEvent(
      shot({
        dates: ['2026-07-01T00:00:00.000Z'],
        reason: 'Concert night',
        place: { name: 'Arena', address: 'Clifton, Karachi' },
      })
    );
    expect(e?.location).toBe('Clifton, Karachi');
    expect(e?.description).toBe('Concert night');
  });
});

// ── Mark done / bury (FR-9.5) ───────────────────────────────────────────────

describe('changeShotStatus', () => {
  it('saves the status first, then resyncs notifications', async () => {
    const calls: string[] = [];
    await changeShotStatus(
      {
        saveStatus: async (id, status) => {
          calls.push(`save:${id}:${status}`);
        },
        resyncNotifications: async () => {
          calls.push('resync');
        },
      },
      's1',
      'done'
    );
    expect(calls).toEqual(['save:s1:done', 'resync']);
  });

  it('buries without resyncing when the save fails', async () => {
    let resynced = false;
    await expect(
      changeShotStatus(
        {
          saveStatus: async () => {
            throw new Error('db locked');
          },
          resyncNotifications: async () => {
            resynced = true;
          },
        },
        's1',
        'buried'
      )
    ).rejects.toThrow('db locked');
    expect(resynced).toBe(false);
  });
});
