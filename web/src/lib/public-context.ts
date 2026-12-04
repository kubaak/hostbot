import { apiRequest } from '@/api/client';
import { ApiError } from '@/api/errors';

/** True when `body` is an object whose `field` is a non-empty string. */
export function hasIdField<K extends string>(field: K) {
  return (body: unknown): body is Record<K, string> =>
    typeof body === 'object' &&
    body !== null &&
    typeof (body as Record<string, unknown>)[field] === 'string' &&
    (body as Record<string, string>)[field] !== '';
}

/**
 * Reads a public context and checks it still belongs to the identity in the
 * route. Another tab can switch the shared cookie, which counts as lost
 * access (the uniform 404), so a page never shows the other identity's data.
 */
export async function readScopedPublicContext<T, K extends keyof T & string>(
  path: string,
  idField: K,
  expectedId: string,
  signal?: AbortSignal,
): Promise<T> {
  const value = await apiRequest<T>(path, { signal });
  if (value[idField] !== expectedId) throw new ApiError('notFound', 404);
  return value;
}
