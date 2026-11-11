import { ApiError } from './errors';

const API_BASE_PATH = '/api';

type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

export interface ApiRequestOptions {
  method?: HttpMethod;
  /** Serialized as JSON. */
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/**
 * Calls the API on the same origin, so its HttpOnly session cookies are sent
 * automatically. Resolves with the parsed JSON body, or `undefined` for 204.
 * Rejects with an ApiError, except when `signal` aborts the request.
 */
export async function apiRequest<T>(
  path: string,
  { method = 'GET', body, headers, signal }: ApiRequestOptions = {},
): Promise<T> {
  let response: Response;

  try {
    response = await fetch(`${API_BASE_PATH}${path}`, {
      method,
      signal,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw ApiError.network();
  }

  let payload: { parsed: boolean; value: unknown };

  // The body arrives after the headers, so the connection can still drop (or
  // the request be aborted) while it is being read.
  try {
    payload = await readJson(response);
  } catch (error) {
    if (signal?.aborted) throw error;
    throw ApiError.network();
  }

  if (!response.ok) {
    throw ApiError.fromResponse(response.status, payload.value);
  }

  if (!payload.parsed) {
    throw new ApiError('unknown', response.status);
  }

  return payload.value as T;
}

/**
 * An empty body counts as parsed (204 and similar). Error responses from a
 * proxy may be HTML, so unparseable bodies are reported rather than thrown.
 */
async function readJson(
  response: Response,
): Promise<{ parsed: boolean; value: unknown }> {
  const text = await response.text();

  if (text === '') return { parsed: true, value: undefined };

  try {
    return { parsed: true, value: JSON.parse(text) as unknown };
  } catch {
    return { parsed: false, value: undefined };
  }
}
