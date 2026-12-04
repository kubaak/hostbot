import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { apiRequest } from '@/api/client';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/query-keys';
import type {
  Host,
  SignInRequest,
  SignInResponse,
  SignUpRequest,
} from '@/api/types';
import { endHostSession } from '@/app/query-client';
import { announceHostSessionChange } from '@/lib/host-session-channel';

/** Resolves to `null` when nobody is signed in, rather than failing. */
async function fetchHostSession(signal: AbortSignal): Promise<Host | null> {
  try {
    return await apiRequest<Host>('/auth/me', { signal });
  } catch (error) {
    if (isApiError(error, 'unauthorized')) return null;
    throw error;
  }
}

/**
 * Another tab can sign out, or sign in as a different host, which changes the
 * cookie this tab sends. Whenever the session resolves, drop data cached for
 * anyone else before the new session renders.
 */
function dropOtherHostsData(
  queryClient: QueryClient,
  hostId: string | null,
): void {
  const filters = {
    queryKey: queryKeys.host.all,
    predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
      queryKey[1] !== hostId,
  };

  void queryClient.cancelQueries(filters);
  queryClient.removeQueries(filters);
}

/**
 * Makes `host` the current session in this tab and tells other tabs to
 * recheck. Shared by password signin and the Google handoff.
 */
export function adoptHostSession(queryClient: QueryClient, host: Host): void {
  // A different host may have used this browser before.
  queryClient.removeQueries({ queryKey: queryKeys.host.all });
  queryClient.setQueryData(queryKeys.hostSession, host);
  announceHostSessionChange();
}

/** Reads the session a redirect just set; a 401 surfaces as an ApiError. */
export function useCompleteGoogleSignIn() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => apiRequest<Host>('/auth/me'),
    onSuccess: (host) => adoptHostSession(queryClient, host),
  });
}

export function useHostSession() {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: queryKeys.hostSession,
    queryFn: async ({ signal }) => {
      const host = await fetchHostSession(signal);

      dropOtherHostsData(queryClient, host?.id ?? null);

      return host;
    },
  });
}

export function useSignIn() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (credentials: SignInRequest) =>
      apiRequest<SignInResponse>('/auth/signin', {
        method: 'POST',
        body: credentials,
      }),
    onSuccess: ({ host }) => adoptHostSession(queryClient, host),
  });
}

/** Signup creates the account but sets no session cookie; sign in afterwards. */
export function useSignUp() {
  return useMutation({
    mutationFn: (input: SignUpRequest) =>
      apiRequest<Host>('/auth/signup', { method: 'POST', body: input }),
  });
}

/**
 * For the host layout (it must unmount with it). Leaves the layout before
 * clearing the session: clearing first would make the layout redirect with a
 * returnTo, as if the session had expired. `await navigate()` resolves when
 * the router's state changes, but React may commit that later (a transition,
 * once a lazy route has loaded), so the session is cleared only once this
 * hook's component has unmounted.
 */
export function useSignOut() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const mounted = useRef(false);
  const endOnUnmount = useRef(false);

  const end = useCallback(() => {
    endHostSession(queryClient);
    announceHostSessionChange();
  }, [queryClient]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!endOnUnmount.current) return;
      endOnUnmount.current = false;
      end();
    };
  }, [end]);

  return useMutation({
    mutationFn: () =>
      apiRequest<undefined>('/auth/signout', { method: 'POST' }),
    onSuccess: async () => {
      await navigate('/signin', { replace: true });
      if (mounted.current) endOnUnmount.current = true;
      else end();
    },
  });
}
