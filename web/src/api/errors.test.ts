import { describe, expect, it } from 'vitest';
import { ApiError, type ApiErrorKind, isPublicAccessLost } from './errors';

describe('isPublicAccessLost', () => {
  it.each<[ApiErrorKind, number]>([
    ['unauthorized', 401],
    ['notFound', 404],
  ])('treats %s as lost access', (kind, status) => {
    expect(isPublicAccessLost(new ApiError(kind, status))).toBe(true);
  });

  it.each<[ApiErrorKind, number | null]>([
    ['validation', 400],
    ['conflict', 409],
    ['rateLimited', 429],
    ['server', 500],
    ['network', null],
    ['unknown', 418],
  ])('keeps access for a %s failure', (kind, status) => {
    expect(isPublicAccessLost(new ApiError(kind, status))).toBe(false);
  });

  it('ignores errors that are not API errors', () => {
    expect(isPublicAccessLost(new Error('notFound'))).toBe(false);
    expect(isPublicAccessLost(null)).toBe(false);
  });
});
