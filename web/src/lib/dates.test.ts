import { describe, expect, it } from 'vitest';
import { formatDateOnly } from './dates';

describe('formatDateOnly', () => {
  it('formats the calendar date as written, without a time zone shift', () => {
    // A naive `new Date('2026-01-01')` is midnight UTC, which is still
    // 31 December in any time zone west of UTC.
    expect(formatDateOnly('2026-01-01', 'en-GB')).toBe('1 Jan 2026');
    expect(formatDateOnly('2026-12-31', 'en-GB')).toBe('31 Dec 2026');
  });

  it('returns malformed values unchanged', () => {
    expect(formatDateOnly('not-a-date', 'en-GB')).toBe('not-a-date');
  });
});
