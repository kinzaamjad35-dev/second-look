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
