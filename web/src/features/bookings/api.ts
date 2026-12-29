import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { apiRequest } from '@/api/client';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/query-keys';
import type {
  Booking,
  BookingDetail,
  CoordinatorTokenResponse,
  CreateBookingRequest,
  CreateBookingResponse,
  GuestLinkTokenResponse,
  Host,
  ReleaseRegistrationResponse,
  RevokeAccessResponse,
  UpdateBookingRequest,
} from '@/api/types';
import { useCurrentHost } from '@/app/current-host';

export function useBookings() {
  const { id: hostId } = useCurrentHost();

  return useQuery({
    queryKey: queryKeys.host.bookings(hostId),
    queryFn: ({ signal }) => apiRequest<Booking[]>('/bookings', { signal }),
  });
}

export function useBooking(bookingId: string) {
  const { id: hostId } = useCurrentHost();

  return useQuery({
    queryKey: queryKeys.host.booking(hostId, bookingId),
    queryFn: ({ signal }) =>
      apiRequest<BookingDetail>(`/bookings/${encodeURIComponent(bookingId)}`, {
        signal,
      }),
  });
}

/** Only the list: details are keyed beneath it and are updated directly. */
function invalidateBookingList(queryClient: QueryClient, hostId: string) {
  return queryClient.invalidateQueries({
    queryKey: queryKeys.host.bookings(hostId),
    exact: true,
  });
}

/**
 * The response carries the one-time coordinator token. It is returned to the
 * caller only; it is never written to the query cache.
 */
export function useCreateBooking() {
  const queryClient = useQueryClient();
  const { id: hostId } = useCurrentHost();

  return useMutation({
    meta: { hostId },
    gcTime: 0,
    mutationFn: ({
      accommodationId,
      body,
    }: {
      accommodationId: string;
      body: CreateBookingRequest;
    }) =>
      apiRequest<CreateBookingResponse>(
        `/accommodations/${encodeURIComponent(accommodationId)}/bookings`,
        { method: 'POST', body },
      ),
    onSuccess: () => invalidateBookingList(queryClient, hostId),
  });
}

/**
 * A 404 on a write usually means the booking was closed (or its deadline
 * passed) elsewhere, so reload it to show the real status.
 */
function useInvalidateBookingOnNotFound(bookingId: string) {
  const queryClient = useQueryClient();
  const { id: hostId } = useCurrentHost();

  return (error: unknown) => {
    if (isApiError(error, 'notFound')) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.host.booking(hostId, bookingId),
      });
    }
  };
}

export function useUpdateBooking(bookingId: string) {
  const queryClient = useQueryClient();
  const { id: hostId } = useCurrentHost();
  const refreshOnNotFound = useInvalidateBookingOnNotFound(bookingId);

  return useMutation({
    meta: { hostId },
    mutationFn: (body: UpdateBookingRequest) =>
      apiRequest<BookingDetail>(`/bookings/${encodeURIComponent(bookingId)}`, {
        method: 'PATCH',
        body,
      }),
    onSuccess: async (booking) => {
      // Another host may have signed in since; never write into their cache.
      const session = queryClient.getQueryData<Host | null>(
        queryKeys.hostSession,
      );

      if (session?.id === hostId) {
        const key = queryKeys.host.booking(hostId, bookingId);

        // A fetch that started before the save would land afterwards with
        // pre-save data and overwrite it.
        await queryClient.cancelQueries({ queryKey: key, exact: true });
        queryClient.setQueryData(key, booking);
      }

      return invalidateBookingList(queryClient, hostId);
    },
    onError: refreshOnNotFound,
  });
}

export function useRegenerateCoordinatorToken(bookingId: string) {
  const { id: hostId } = useCurrentHost();
  const refreshOnNotFound = useInvalidateBookingOnNotFound(bookingId);

  return useMutation({
    meta: { hostId },
    // The response holds a one-time token: don't keep it in the mutation cache.
    gcTime: 0,
    onError: refreshOnNotFound,
    mutationFn: () =>
      apiRequest<CoordinatorTokenResponse>(
        `/bookings/${encodeURIComponent(bookingId)}/regenerate-coordinator-token`,
        { method: 'POST' },
      ),
  });
}

export function useRevokeCoordinatorAccess(bookingId: string) {
  const { id: hostId } = useCurrentHost();

  return useMutation({
    meta: { hostId },
    mutationFn: () =>
      apiRequest<RevokeAccessResponse>(
        `/bookings/${encodeURIComponent(bookingId)}/coordinator-access`,
        { method: 'DELETE' },
      ),
  });
}

/** Re-reads the booking after a write that changes what it shows. */
function useRefreshBooking(bookingId: string) {
  const queryClient = useQueryClient();
  const { id: hostId } = useCurrentHost();

  return () =>
    queryClient.invalidateQueries({
      queryKey: queryKeys.host.booking(hostId, bookingId),
    });
}

/** The booking's one guest link. The old link stops adding guests. */
export function useGenerateGuestLink(bookingId: string) {
  const { id: hostId } = useCurrentHost();
  const refreshOnNotFound = useInvalidateBookingOnNotFound(bookingId);
  const refresh = useRefreshBooking(bookingId);

  return useMutation({
    meta: { hostId },
    // The response holds a one-time token: don't keep it in the mutation cache.
    gcTime: 0,
    onError: refreshOnNotFound,
    // Not awaited, so the one-time link shows without waiting for the read.
    onSuccess: () => void refresh(),
    mutationFn: () =>
      apiRequest<GuestLinkTokenResponse>(
        `/bookings/${encodeURIComponent(bookingId)}/guest-link`,
        { method: 'POST' },
      ),
  });
}

export function useRevokeGuestLink(bookingId: string) {
  const { id: hostId } = useCurrentHost();
  const refresh = useRefreshBooking(bookingId);

  return useMutation({
    meta: { hostId },
    // A 404 means there was no active link, which the booking shows too.
    onSettled: () => refresh(),
    mutationFn: () =>
      apiRequest<RevokeAccessResponse>(
        `/bookings/${encodeURIComponent(bookingId)}/guest-link`,
        { method: 'DELETE' },
      ),
  });
}

/** Removes a registration with its details, freeing its place. */
export function useReleaseGuestRegistration(bookingId: string) {
  const { id: hostId } = useCurrentHost();
  const refresh = useRefreshBooking(bookingId);

  return useMutation({
    meta: { hostId },
    onSettled: () => refresh(),
    mutationFn: (guestId: string) =>
      apiRequest<ReleaseRegistrationResponse>(
        `/bookings/${encodeURIComponent(bookingId)}/guests/${encodeURIComponent(guestId)}/registration`,
        { method: 'DELETE' },
      ),
  });
}
