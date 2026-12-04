import { afterEach, describe, expect, it, vi } from 'vitest';
import { isApiError } from '@/api/errors';
import { json, mockApi } from '@/test/mock-api';
import { hasIdField, readScopedPublicContext } from './public-context';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('hasIdField', () => {
  const isSession = hasIdField('bookingId');

  it.each([
    [undefined, false],
    [null, false],
    ['b1', false],
    [{}, false],
    [{ bookingId: '' }, false],
    [{ bookingId: 1 }, false],
    [{ bookingId: 'b1' }, true],
  ])('%j -> %s', (body, expected) => {
    expect(isSession(body)).toBe(expected);
  });
});

describe('readScopedPublicContext', () => {
  it('returns the context when its ID matches the route', async () => {
    mockApi({ 'GET /public/thing': () => json({ id: 'a', name: 'x' }) });

    await expect(
      readScopedPublicContext<{ id: string; name: string }, 'id'>(
        '/public/thing',
        'id',
        'a',
      ),
    ).resolves.toEqual({ id: 'a', name: 'x' });
  });

  it('treats a context for another identity as lost access', async () => {
    mockApi({ 'GET /public/thing': () => json({ id: 'b' }) });

    const error = await readScopedPublicContext<{ id: string }, 'id'>(
      '/public/thing',
      'id',
      'a',
    ).catch((cause: unknown) => cause);

    expect(isApiError(error, 'notFound')).toBe(true);
  });
});
