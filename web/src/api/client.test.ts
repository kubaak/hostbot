import { describe, expect, it, vi } from 'vitest';
import { json, mockApi, nestError } from '@/test/mock-api';
import { apiRequest } from './client';
import { ApiError } from './errors';

describe('apiRequest', () => {
  it('sends JSON to the /api prefix and parses the response', async () => {
    const { requests } = mockApi({
      'POST /accommodations': () => json({ id: 'a1' }, 201),
    });

    const result = await apiRequest('/accommodations', {
      method: 'POST',
      body: { name: 'Flat' },
    });

    expect(result).toEqual({ id: 'a1' });
    expect(requests).toEqual([
      { method: 'POST', path: '/accommodations', body: { name: 'Flat' } },
    ]);
  });

  it('resolves to undefined for 204 responses', async () => {
    mockApi({ 'POST /auth/signout': () => ({ status: 204 }) });

    await expect(
      apiRequest('/auth/signout', { method: 'POST' }),
    ).resolves.toBeUndefined();
  });

  it('maps statuses to error kinds and keeps validation messages', async () => {
    mockApi({
      'POST /accommodations': () =>
        nestError(400, [
          'name should not be empty',
          'timeZone must be a string',
        ]),
      'GET /auth/me': () => nestError(401, 'Unauthorized'),
      'GET /bookings': () => nestError(429, 'ThrottlerException'),
    });

    await expect(
      apiRequest('/accommodations', { method: 'POST', body: {} }),
    ).rejects.toMatchObject({
      kind: 'validation',
      status: 400,
      messages: ['name should not be empty', 'timeZone must be a string'],
    });
    await expect(apiRequest('/auth/me')).rejects.toMatchObject({
      kind: 'unauthorized',
    });
    await expect(apiRequest('/bookings')).rejects.toMatchObject({
      kind: 'rateLimited',
    });
  });

  it('reports a non-JSON error page from a proxy by status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response('<h1>Bad gateway</h1>', { status: 502 })),
      ),
    );

    await expect(apiRequest('/bookings')).rejects.toMatchObject({
      kind: 'server',
      status: 502,
      messages: [],
    });
  });

  it('reports a failed connection as a network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );

    const error = await apiRequest('/bookings').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: 'network', status: null });
  });

  it('reports a connection lost while reading the body as a network error', async () => {
    const failingBody = new ReadableStream({
      start(controller) {
        controller.error(new TypeError('network error'));
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(failingBody, { status: 200 }))),
    );

    const error = await apiRequest('/bookings').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ kind: 'network', status: null });
  });

  it('rethrows an abort that happens while reading the body', async () => {
    const controller = new AbortController();
    const abortError = new DOMException('Aborted', 'AbortError');
    const abortedBody = new ReadableStream({
      start(stream) {
        controller.abort();
        stream.error(abortError);
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response(abortedBody, { status: 200 }))),
    );

    await expect(
      apiRequest('/bookings', { signal: controller.signal }),
    ).rejects.toBe(abortError);
  });

  it('rethrows aborts instead of reporting a network error', async () => {
    const controller = new AbortController();
    const abortError = new DOMException('Aborted', 'AbortError');

    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        controller.abort();
        return Promise.reject(abortError);
      }),
    );

    await expect(
      apiRequest('/bookings', { signal: controller.signal }),
    ).rejects.toBe(abortError);
  });
});
