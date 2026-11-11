import { vi } from 'vitest';

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface MockResponse {
  status?: number;
  body?: unknown;
}

type Handler = (requestBody: unknown) => MockResponse | Promise<MockResponse>;

/** Keyed by method and path without the /api prefix, e.g. 'POST /auth/signin'. */
export type MockRoutes = Partial<Record<`${Method} /${string}`, Handler>>;

export interface RecordedRequest {
  method: string;
  path: string;
  body: unknown;
}

/**
 * Replaces fetch with a router over `routes`. A request with no handler fails
 * the test, so every API call a test makes has to be declared.
 */
export function mockApi(routes: MockRoutes) {
  const requests: RecordedRequest[] = [];

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const method = init.method ?? 'GET';
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.pathname
            : input.url;
      const path = url.replace(/^\/api/, '');
      const body =
        typeof init.body === 'string'
          ? (JSON.parse(init.body) as unknown)
          : undefined;

      requests.push({ method, path, body });

      const handler = routes[`${method} ${path}` as keyof MockRoutes];

      if (!handler) {
        throw new Error(`Unexpected API request: ${method} ${path}`);
      }

      const { status = 200, body: responseBody } = await handler(body);

      return new Response(
        responseBody === undefined ? null : JSON.stringify(responseBody),
        { status, headers: { 'Content-Type': 'application/json' } },
      );
    },
  );

  vi.stubGlobal('fetch', fetchMock);

  return { requests };
}

export const json = (body: unknown, status = 200): MockResponse => ({
  status,
  body,
});

export const nestError = (status: number, message: string | string[]) =>
  json({ statusCode: status, message }, status);
