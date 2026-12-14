import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime } from './utils';

describe('date formatting', () => {
  it('formats dates, and local YYYY-MM-DD dates without shifting the day', () => {
    expect(formatDate(undefined)).toBe('—');
    expect(formatDate('2026-12-14')).toMatch(/14/);
  });

  it('formats a date with its time (toLocaleDateString cannot: it throws on timeStyle)', () => {
    const at = new Date(2026, 11, 14, 17, 5).toISOString();
    const text = formatDateTime(at);
    expect(text).toMatch(/2026/);
    expect(text).toMatch(/5:05|17:05/);
    expect(formatDateTime(undefined)).toBe('—');
  });
});
