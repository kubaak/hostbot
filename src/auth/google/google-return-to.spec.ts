import { DEFAULT_RETURN_TO, sanitizeReturnTo } from './google-return-to';

describe('sanitizeReturnTo', () => {
  it.each([
    '//evil.com',
    '/\\evil',
    'https://evil.com',
    'app/bookings',
    '/app\\x',
    '/app\nSet-Cookie: x',
    '/app\u0000',
    '',
    undefined,
    ['/app'],
    42,
    `/${'a'.repeat(2000)}`,
  ])('falls back to the default for %p', (value) => {
    expect(sanitizeReturnTo(value)).toBe(DEFAULT_RETURN_TO);
  });

  it.each(['/app/bookings?x=1', '/', '/app#frag'])('keeps %s', (value) => {
    expect(sanitizeReturnTo(value)).toBe(value);
  });
});
