import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/api/client';
import { ApiError, isApiError } from '@/api/errors';
import { queryKeys } from '@/api/query-keys';
import type {
  CoordinatorBooking,
  GuestTokenResponse,
  RevokeAccessResponse,
} from '@/api/types';

/** Lost access looks the same whatever the cause: 401 or 404. */
export function accessLost(error: unknown): boolean {
  return isApiError(error, 'unauthorized') || isApiError(error, 'notFound');
}

/**
 * Reads the booking the coordinator cookie authorizes. Another tab can switch
 * the cookie to a different booking, which counts as lost access here, so
 * this page never shows the other booking.
 */
async function readCoordinatorBooking(bookingId: string, signal: AbortSignal) {
  const value = await apiRequest<CoordinatorBooking>(
    '/public/coordinator/booking',
    { signal },
  );
  if (value.bookingId !== bookingId) throw new ApiError('notFound', 404);
  return value;
}

export function useCoordinatorBooking(bookingId: string, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.coordinator.booking(bookingId),
    queryFn: ({ signal }) => readCoordinatorBooking(bookingId, signal),
    enabled,
    // Progress refreshes when the coordinator returns to the tab, spaced out
    // by the default stale time. Once access is lost there is nothing to
    // refresh until a new link is opened.
    refetchOnWindowFocus: (query) => !accessLost(query.state.error),
  });
}

/**
 * A 404 from a write doesn't by itself mean the session is gone: the host may
 * have revoked that guest's link or removed the slot first. Re-reading the
 * booking tells the two apart: the page shows the unavailable notice only if
 * the read fails too. The mutation stays pending until the read finishes.
 */
function useRefreshAfterWrite(bookingId: string) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.coordinator.booking(bookingId);

  return {
    onSuccess: () => {
      // Not awaited: the new link should show without waiting for the list.
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: async (error: Error) => {
      if (accessLost(error)) await queryClient.invalidateQueries({ queryKey });
    },
  };
}

export function useGenerateGuestLink(bookingId: string) {
  const refresh = useRefreshAfterWrite(bookingId);

  return useMutation({
    // The response holds a one-time token: don't keep it in the mutation cache.
    gcTime: 0,
    mutationFn: (guestId: string) =>
      apiRequest<GuestTokenResponse>(
        `/public/coordinator/guests/${encodeURIComponent(guestId)}/token`,
        { method: 'POST' },
      ),
    ...refresh,
  });
}

export function useRevokeGuestLink(bookingId: string) {
  const refresh = useRefreshAfterWrite(bookingId);

  return useMutation({
    mutationFn: (guestId: string) =>
      apiRequest<RevokeAccessResponse>(
        `/public/coordinator/guests/${encodeURIComponent(guestId)}/access`,
        { method: 'DELETE' },
      ),
    ...refresh,
  });
}
