import type { DateOnly } from '@/api/types';

/**
 * Formats a `YYYY-MM-DD` stay date for display. The date is pinned to UTC on
 * both sides, so the browser's time zone can never shift it by a day.
 */
export function formatDateOnly(
  value: DateOnly,
  locale?: string,
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string {
  const [year, month, day] = value.split('-').map(Number);

  if (!year || !month || !day) return value;

  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** Formats a check-in/check-out pair, such as "3 Jul 2026 – 6 Jul 2026". */
export function formatStay(
  checkIn: DateOnly,
  checkOut: DateOnly,
  locale?: string,
): string {
  return `${formatDateOnly(checkIn, locale)} – ${formatDateOnly(checkOut, locale)}`;
}
