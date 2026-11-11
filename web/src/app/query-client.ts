import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/query-keys';
import type { Host } from '@/api/types';

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: {
      /**
       * The host whose cookie authenticates this mutation, so a 401 can end
       * that host's session. Signin itself must not set this: its 401 means
       * wrong credentials.
       */
      hostId?: string;
    };
  }
}

const MAX_QUERY_RETRIES = 2;

export function createQueryClient(): QueryClient {
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // Private host keys are ['host', hostId, ...].
        if (query.queryKey[0] === queryKeys.host.all[0]) {
          handleHostError(error, query.queryKey[1]);
        }
      },
    }),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        if (mutation.meta?.hostId) {
          handleHostError(error, mutation.meta.hostId);
        }
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Only transient failures are worth retrying. Never retry a 429: the
        // limit is per minute, so retrying just extends the lockout.
        retry: (failureCount, error) =>
          failureCount < MAX_QUERY_RETRIES &&
          (isApiError(error, 'network') || isApiError(error, 'server')),
      },
      mutations: {
        retry: false,
      },
    },
  });

  /**
   * A 401 only shows that the cookie the request carried was no longer valid.
   * By the time it arrives, someone may have signed in again, here or in
   * another tab, as the same host or a different one. So:
   *
   * - Sent as the host this tab shows: ask the API who is signed in now. If
   *   nobody is, the session fetch signs this tab out and drops host data;
   *   if somebody is, the session survives (and is switched if it changed).
   * - Sent as an earlier host: the session has already moved on, so just
   *   drop that host's stale cache.
   */
  function handleHostError(error: Error, requestHostId: unknown): void {
    if (!isApiError(error, 'unauthorized')) return;

    const current = queryClient.getQueryData<Host | null>(
      queryKeys.hostSession,
    );

    if (current && current.id === requestHostId) {
      // Several requests can fail together; share one session check.
      void queryClient.invalidateQueries(
        { queryKey: queryKeys.hostSession },
        { cancelRefetch: false },
      );
    } else {
      queryClient.removeQueries({
        queryKey: [...queryKeys.host.all, requestHostId],
      });
    }
  }

  return queryClient;
}

/**
 * Drops all cached private host data and marks the host as signed out, which
 * makes the host layout redirect to signin. For an explicit signout; a 401
 * goes through a session check instead (see handleHostError).
 */
export function endHostSession(queryClient: QueryClient): void {
  queryClient.removeQueries({ queryKey: queryKeys.host.all });
  queryClient.setQueryData(queryKeys.hostSession, null);
}
