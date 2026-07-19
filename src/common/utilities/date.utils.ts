import { parse, startOfDay, isAfter } from 'date-fns';

import { BadRequestException } from '@nestjs/common';
import { fromZonedTime } from 'date-fns-tz';

export const DATE_FORMAT = 'yyyy-MM-dd';
export const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_ONLY_PATTERN.test(value)) {
    return false;
  }

  const [yearText, monthText, dayText] = value.split('-');

  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);

  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * Parse a date-only string (YYYY-MM-DD) to a UTC midnight Date.
 */
export function parseDateOnly(value: string): Date {
  if (!value || typeof value !== 'string') {
    throw new BadRequestException('Date must be a valid YYYY-MM-DD format');
  }

  const parsed = parse(value, DATE_FORMAT, new Date(0));

  if (isNaN(parsed.getTime())) {
    throw new BadRequestException('Date must be a valid YYYY-MM-DD format');
  }

  return startOfDay(parsed);
}

/**
 * Check if a date is within a range (inclusive).
 */
export function isDateWithinRange(
  date: Date,
  rangeStart: Date,
  rangeEnd: Date,
): boolean {
  return date >= rangeStart && date <= rangeEnd;
}

export function isDateAfter(
  later: string | Date,
  earlier: string | Date,
): boolean {
  const laterDate = typeof later === 'string' ? parseDateOnly(later) : later;

  const earlierDate =
    typeof earlier === 'string' ? parseDateOnly(earlier) : earlier;

  if (!laterDate || !earlierDate) {
    return false;
  }

  return isAfter(laterDate, earlierDate);
}

export function getAccessExpiration(checkIn: string, timeZone: string): Date {
  if (!isValidDateOnly(checkIn)) {
    throw new BadRequestException('checkIn must be a valid YYYY-MM-DD date');
  }

  const fn = fromZonedTime;
  const expiresAt = fn(`${checkIn}T00:00:00`, timeZone);

  if (Number.isNaN(expiresAt.getTime())) {
    throw new BadRequestException('Invalid accommodation time zone');
  }

  return expiresAt;
}
