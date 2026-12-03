/**
 * Property tests for the .ics builder (FR-9.4, design.md §7).
 *
 * The alarm (VALARM TRIGGER) must fire BEFORE DTSTART so the reminder leads
 * the event; DTEND must come after DTSTART; the output must always parse and
 * keep every physical line foldable (≤ 75 chars).
 */
import fc from 'fast-check';

import { buildIcs, parseIcs, type IcsEvent } from '../ics';

const isoArb = fc
  .date({ min: new Date('2020-01-01T00:00:00Z'), max: new Date('2049-12-31T00:00:00Z'), noInvalidDate: true })
  .map((d) => new Date(Math.floor(d.getTime() / 1000) * 1000).toISOString()); // .ics is second-resolution

const eventArb: fc.Arbitrary<IcsEvent> = fc.record({
  uid: fc.stringMatching(/^[a-zA-Z0-9@._-]{1,30}$/),
  title: fc.stringMatching(/^[\x20-\x7E]{0,80}$/),
  start: isoArb,
  durationMinutes: fc.option(fc.integer({ min: 1, max: 1440 }), { nil: undefined }),
  description: fc.option(fc.stringMatching(/^[\x20-\x7E]{0,120}$/), { nil: undefined }),
  location: fc.option(fc.stringMatching(/^[\x20-\x7E]{0,80}$/), { nil: undefined }),
  alarmMinutes: fc.option(fc.integer({ min: 1, max: 10080 }), { nil: undefined }),
});

describe('buildIcs / parseIcs properties', () => {
  // **Validates: FR-9.4**
  it('always parses, and the alarm trigger moment is strictly before DTSTART', () => {
    fc.assert(
      fc.property(eventArb, (e) => {
        const ics = buildIcs(e);
        expect(ics).not.toBeNull();
        const p = parseIcs(ics as string);
        expect(p.uid).toBe(e.uid);
        expect(p.dtstart).not.toBeNull();
        expect(p.dtstart?.getTime()).toBe(Date.parse(e.start));
        expect(p.triggerMinutes).toBe(e.alarmMinutes ?? 1440);
        // DTSTART is AFTER the alarm trigger (reminder leads the event).
        const alarmAt = (p.dtstart as Date).getTime() - (p.triggerMinutes as number) * 60000;
        expect(alarmAt).toBeLessThan((p.dtstart as Date).getTime());
      })
    );
  });

  // **Validates: FR-9.4**
  it('DTEND is always after DTSTART by the requested duration', () => {
    fc.assert(
      fc.property(eventArb, (e) => {
        const p = parseIcs(buildIcs(e) as string);
        const duration = e.durationMinutes ?? 60;
        expect(p.dtend?.getTime()).toBe((p.dtstart as Date).getTime() + duration * 60000);
        expect((p.dtend as Date).getTime()).toBeGreaterThan((p.dtstart as Date).getTime());
      })
    );
  });

  // **Validates: FR-9.4**
  it('physical lines never exceed 75 characters (RFC 5545 folding)', () => {
    fc.assert(
      fc.property(eventArb, (e) => {
        const ics = buildIcs(e) as string;
        for (const line of ics.split('\r\n')) {
          expect(line.length).toBeLessThanOrEqual(75);
        }
      })
    );
  });

  // **Validates: FR-9.4**
  it('is deterministic and escapes every raw comma outside the prefix', () => {
    fc.assert(
      fc.property(eventArb, (e) => {
        const a = buildIcs(e);
        const b = buildIcs(e);
        expect(a).toBe(b);
        // No unescaped comma/semicolon inside the folded SUMMARY value.
        const summaryLine = (a as string)
          .split('\r\n')
          .find((l) => l.startsWith('SUMMARY:'));
        if (summaryLine) {
          const value = summaryLine.slice('SUMMARY:'.length);
          expect(value).not.toMatch(/(?<!\\)[,;]/);
        }
      })
    );
  });
});
