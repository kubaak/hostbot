import {
  useMutation,
  useQueries,
  useQueryClient,
  type UseQueryOptions,
  type UseQueryResult,
} from '@tanstack/react-query';
import { apiRequest } from '@/api/client';
import { isApiError, isPublicAccessLost } from '@/api/errors';
import { queryKeys } from '@/api/query-keys';
import type {
  CoordinatorBooking,
  GuestLinkTokenResponse,
  ReleaseRegistrationResponse,
  RevokeAccessResponse,
} from '@/api/types';
import { readScopedPublicContext } from '@/lib/public-context';

export function readCoordinatorBooking(
  bookingId: string,
  signal?: AbortSignal,
) {
  return readScopedPublicContext<CoordinatorBooking, 'bookingId'>(
    '/public/coordinator/booking',
    'bookingId',
    bookingId,
    signal,
  );
}

/**
 * A write 404ed and the booking re-read then failed for another reason
 * (network, rate limit). The page's refresh banner already shows `cause`, so
 * the row shows nothing of its own.
 */
export class CoordinatorRecheckError extends Error {
  constructor(readonly cause: unknown) {
    super('Booking re-read failed');
    this.name = 'CoordinatorRecheckError';
  }
}

export function useCoordinatorBooking(
  bookingId?: string,
): UseQueryResult<CoordinatorBooking> | undefined {
  // No observer or cache entry until the invitation supplies an identity.
  const queries: UseQueryOptions<CoordinatorBooking>[] = bookingId
    ? [
        {
          queryKey: queryKeys.coordinator.booking(bookingId),
          queryFn: ({ signal }) => readCoordinatorBooking(bookingId, signal),
          // Return-to-tab refreshes retain the normal stale time, but stop
          // once access is lost.
          refetchOnWindowFocus: (query) =>
            !isPublicAccessLost(query.state.error),
        },
      ]
    : [];
  const [booking] = useQueries({
    queries,
  });
  return booking;
}

/**
 * A 404 from a write doesn't by itself mean the session is gone: the host may
 * have revoked the guest link, released or removed the slot first. Re-reading the
 * booking tells the two apart, so the mutation stays pending until the read
 * finishes:
 *
 * - The read fails with lost access: the page shows the unavailable notice.
 * - The read fails for another reason (network, rate limit): the cause is
 *   unknown, so the mutation fails with CoordinatorRecheckError, not a slot
 *   message; the page banner shows the read's error.
 * - The read succeeds: the original error stands and is about the slot.
 */
function useCoordinatorWrite<T, V>(
  bookingId: string,
  write: (variables: V) => Promise<T>,
  /** The booking as the write leaves it, shown until the re-read lands. */
  applyWrite: (booking: CoordinatorBooking, variables: V) => CoordinatorBooking,
) {
  const queryClient = useQueryClient();
  const queryKey = queryKeys.coordinator.booking(bookingId);

  return useMutation({
    mutationKey: queryKey,
    // A generate response holds a one-time token: don't keep it in the
    // mutation cache.
    gcTime: 0,
    mutationFn: async (variables: V) => {
      try {
        return await write(variables);
      } catch (error) {
        if (isPublicAccessLost(error)) {
          try {
            await queryClient.invalidateQueries(
              { queryKey },
              { throwOnError: true },
            );
          } catch (readError) {
            if (isPublicAccessLost(readError)) throw readError;
            throw new CoordinatorRecheckError(readError);
          }
        } else if (isApiError(error, 'conflict')) {
          // Lost a race with another write: show the current state so the
          // coordinator retries against it. Not awaited; the row shows the
          // conflict meanwhile.
          void queryClient.invalidateQueries({ queryKey });
        }
        throw error;
      }
    },
    onSuccess: (_response, variables) => {
      // Update the booking right away, so the page offers the matching
      // action (replace with confirmation, or no revoke), then re-read it:
      // other slots may have changed since the last read (a guest submitted),
      // and setQueryData would otherwise mark the old data fresh.
      const patch = () => {
        const cached = queryClient
          .getQueryCache()
          .find<CoordinatorBooking>({ queryKey, exact: true });
        // Nothing shows the booking any more (the session ended and its
        // queries were removed): a re-read would only spend rate limit.
        if (!cached?.getObserversCount()) return;
        // A read since this write was sent may have found access lost.
        // setQueryData would clear that error and bring the booking back.
        if (isPublicAccessLost(cached.state.error)) return;
        queryClient.setQueryData<CoordinatorBooking>(
          queryKey,
          (current) => current && applyWrite(current, variables),
        );
        // Starts after the write, so the read includes it. Not awaited.
        void queryClient.invalidateQueries({ queryKey });
      };

      // A read in flight may have started before this write, so patch after
      // it lands, or its data would overwrite the patch. Don't cancel it: it
      // may be another write's 404 re-read, and a cancelled read resolves
      // with the old data, which would pass for confirmed access. Not
      // awaited, so a one-time token shows without waiting for the read.
      const query = queryClient
        .getQueryCache()
        .find<CoordinatorBooking>({ queryKey, exact: true });

      if (query?.state.fetchStatus === 'fetching') {
        // fetch() joins the running read and settles once its data or error
        // is in the cache (`query.promise` settles before that).
        void query.fetch().then(patch, patch);
      } else {
        // A paused read (offline) may not settle for a long time. Patch now;
        // the re-read in patch() replaces the paused one, so its pre-write
        // data never lands.
        patch();
      }
    },
  });
}

const withGuestLink =
  (hasActiveGuestLink: boolean) =>
  (booking: CoordinatorBooking): CoordinatorBooking => ({
    ...booking,
    hasActiveGuestLink,
  });

/** The booking's one guest link. The old link stops adding guests. */
export function useGenerateGuestLink(bookingId: string) {
  return useCoordinatorWrite<GuestLinkTokenResponse, void>(
    bookingId,
    () =>
      apiRequest<GuestLinkTokenResponse>('/public/coordinator/guest-link', {
        method: 'POST',
      }),
    withGuestLink(true),
  );
}

export function useRevokeGuestLink(bookingId: string) {
  return useCoordinatorWrite<RevokeAccessResponse, void>(
    bookingId,
    () =>
      apiRequest<RevokeAccessResponse>('/public/coordinator/guest-link', {
        method: 'DELETE',
      }),
    withGuestLink(false),
  );
}

/** Returns a submitted registration to pending, discarding its details unseen. */
export function useReleaseGuestRegistration(bookingId: string) {
  return useCoordinatorWrite<ReleaseRegistrationResponse, string>(
    bookingId,
    (guestId) =>
      apiRequest<ReleaseRegistrationResponse>(
        `/public/coordinator/guests/${encodeURIComponent(guestId)}/registration`,
        { method: 'DELETE' },
      ),
    (booking, guestId) => ({
      ...booking,
      submittedGuestCount: Math.max(0, booking.submittedGuestCount - 1),
      guestRegistrations: booking.guestRegistrations.map((slot) =>
        slot.id === guestId ? { id: slot.id, status: 'pending' } : slot,
      ),
    }),
  );
}
