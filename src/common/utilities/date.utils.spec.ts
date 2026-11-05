import {
  parseDateOnly,
  formatDateOnly,
  validateDateRange,
  isDateWithinRange,
} from './date.utils';
import { BadRequestException } from '@nestjs/common';

describe('Date Utils', () => {
  describe('parseDateOnly', () => {
    it('should parse valid YYYY-MM-DD date', () => {
      const date = parseDateOnly('2026-08-10');
      expect(date).toBeInstanceOf(Date);
      expect(date.getUTCFullYear()).toBe(2026);
      expect(date.getUTCMonth()).toBe(7); // August is 7 (0-indexed)
      expect(date.getUTCDate()).toBe(10);
    });

    it('should return UTC midnight', () => {
      const date = parseDateOnly('2026-08-10');
      expect(date.getUTCHours()).toBe(0);
      expect(date.getUTCMinutes()).toBe(0);
      expect(date.getUTCSeconds()).toBe(0);
      expect(date.getUTCMilliseconds()).toBe(0);
    });

    it('should throw for invalid date format', () => {
      expect(() => parseDateOnly('08/10/2026')).toThrow(BadRequestException);
      expect(() => parseDateOnly('invalid')).toThrow(BadRequestException);
      expect(() => parseDateOnly('')).toThrow(BadRequestException);
    });

    it('should throw for null/undefined', () => {
      // @ts-expect-error Deliberately pass null to test runtime input validation.
      expect(() => parseDateOnly(null)).toThrow(BadRequestException);

      // @ts-expect-error Deliberately pass undefined to test runtime input validation.
      expect(() => parseDateOnly(undefined)).toThrow(BadRequestException);
    });
  });

  describe('formatDateOnly', () => {
    it('should format date to YYYY-MM-DD', () => {
      const date = new Date('2026-08-10T00:00:00.000Z');
      expect(formatDateOnly(date)).toBe('2026-08-10');
    });

    it('should pad single digit months and days', () => {
      const date = new Date('2026-01-05T00:00:00.000Z');
      expect(formatDateOnly(date)).toBe('2026-01-05');
    });
  });

  describe('validateDateRange', () => {
    it('should not throw for valid range (checkOut after checkIn)', () => {
      const start = new Date('2026-08-10');
      const end = new Date('2026-08-14');
      expect(() => validateDateRange(start, end)).not.toThrow();
    });

    it('should throw when checkOut equals checkIn', () => {
      const date = new Date('2026-08-10');
      expect(() => validateDateRange(date, date)).toThrow(BadRequestException);
    });

    it('should throw when checkOut is before checkIn', () => {
      const start = new Date('2026-08-14');
      const end = new Date('2026-08-10');
      expect(() => validateDateRange(start, end)).toThrow(BadRequestException);
    });

    it('should include field prefix in error message', () => {
      const start = new Date('2026-08-14');
      const end = new Date('2026-08-10');
      try {
        validateDateRange(start, end, 'guest');
        fail('Should have thrown');
      } catch (e) {
        expect((e as BadRequestException).message).toContain('guest');
      }
    });
  });

  describe('isDateWithinRange', () => {
    it('should return true for date within range', () => {
      const rangeStart = new Date('2026-08-10');
      const rangeEnd = new Date('2026-08-14');
      const date = new Date('2026-08-12');
      expect(isDateWithinRange(date, rangeStart, rangeEnd)).toBe(true);
    });

    it('should return true for date equal to start', () => {
      const rangeStart = new Date('2026-08-10');
      const rangeEnd = new Date('2026-08-14');
      expect(isDateWithinRange(rangeStart, rangeStart, rangeEnd)).toBe(true);
    });

    it('should return true for date equal to end', () => {
      const rangeStart = new Date('2026-08-10');
      const rangeEnd = new Date('2026-08-14');
      expect(isDateWithinRange(rangeEnd, rangeStart, rangeEnd)).toBe(true);
    });

    it('should return false for date before range', () => {
      const rangeStart = new Date('2026-08-10');
      const rangeEnd = new Date('2026-08-14');
      const date = new Date('2026-08-09');
      expect(isDateWithinRange(date, rangeStart, rangeEnd)).toBe(false);
    });

    it('should return false for date after range', () => {
      const rangeStart = new Date('2026-08-10');
      const rangeEnd = new Date('2026-08-14');
      const date = new Date('2026-08-15');
      expect(isDateWithinRange(date, rangeStart, rangeEnd)).toBe(false);
    });
  });

  describe('round-trip parsing and formatting', () => {
    it('should preserve date through parse and format', () => {
      const original = '2026-08-10';
      const parsed = parseDateOnly(original);
      const formatted = formatDateOnly(parsed);
      expect(formatted).toBe(original);
    });
  });
});
