import { formatBytes, formatTakenAt } from '../format';

describe('format', () => {
  it('formats sizes', () => {
    expect(formatBytes(0)).toBe('unknown size');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(487_200)).toBe('476 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.0 MB');
  });
  it('formats dates', () => {
    expect(formatTakenAt('2026-11-28T12:00:00')).toBe('28 Nov 2026');
    expect(formatTakenAt('nope')).toBe('unknown date');
  });
});

import { relativeDemoShots } from '../demoShots';
import { risingSoon } from '@/src/features/rules/rising';

describe('relativeDemoShots', () => {
  it('puts dated demo shots into the next 14 days so Rising soon is never empty', () => {
    const now = new Date('2026-11-28T10:00:00');
    const items = risingSoon(relativeDemoShots(now), now);
    expect(items.length).toBeGreaterThanOrEqual(3);
  });
});
