import { describe, expect, it } from 'vitest';
import { DEFAULT_HOST_ROUTE, safeReturnTo } from './safe-return-to';

describe('safeReturnTo', () => {
  it.each([
    ['/app/accommodations', '/app/accommodations'],
    ['/app/bookings?status=open', '/app/bookings?status=open'],
    ['/app', '/app'],
  ])('keeps the internal host route %s', (input, expected) => {
    expect(safeReturnTo(input)).toBe(expected);
  });

  it.each([
    null,
    '',
    'https://evil.test/app',
    '//evil.test/app',
    '/\\evil.test/app',
    'javascript:alert(1)',
    '/signin',
    '/guest',
    '/application',
    '/app/../guest',
  ])('falls back to the default route for %s', (input) => {
    expect(safeReturnTo(input)).toBe(DEFAULT_HOST_ROUTE);
  });
});
