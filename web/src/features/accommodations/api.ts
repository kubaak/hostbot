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
  Accommodation,
  CreateAccommodationRequest,
  Host,
  UpdateAccommodationRequest,
} from '@/api/types';
import { useCurrentHost } from '@/app/current-host';

const accommodationPath = (accommodationId: string) =>
  `/accommodations/${encodeURIComponent(accommodationId)}`;

/** Active accommodations only; the API hides soft-deleted ones. */
export function useAccommodations() {
  const { id: hostId } = useCurrentHost();

  return useQuery({
    queryKey: queryKeys.host.accommodations(hostId),
    queryFn: ({ signal }) =>
      apiRequest<Accommodation[]>('/accommodations', { signal }),
  });
}

/** A deleted, unknown or foreign accommodation is a 404. */
export function useAccommodation(accommodationId: string) {
  const { id: hostId } = useCurrentHost();

  return useQuery({
    queryKey: queryKeys.host.accommodation(hostId, accommodationId),
    queryFn: ({ signal }) =>
      apiRequest<Accommodation>(accommodationPath(accommodationId), {
        signal,
      }),
  });
}

/** Only the list: details are keyed beneath it and are updated directly. */
function invalidateAccommodationList(queryClient: QueryClient, hostId: string) {
  return queryClient.invalidateQueries({
    queryKey: queryKeys.host.accommodations(hostId),
    exact: true,
  });
}

export function useCreateAccommodation() {
  const queryClient = useQueryClient();
  const { id: hostId } = useCurrentHost();

  return useMutation({
    meta: { hostId },
    mutationFn: (input: CreateAccommodationRequest) =>
      apiRequest<Accommodation>('/accommodations', {
        method: 'POST',
        body: input,
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: queryKeys.host.accommodations(hostId),
      }),
  });
}

/**
 * A 404 on a write means the accommodation was deleted elsewhere, so reload it
 * to show that instead of the stale form.
 */
function useInvalidateAccommodationOnNotFound(accommodationId: string) {
  const queryClient = useQueryClient();
  const { id: hostId } = useCurrentHost();

  return (error: unknown) => {
    if (isApiError(error, 'notFound')) {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.host.accommodation(hostId, accommodationId),
      });
    }
  };
}

export function useUpdateAccommodation(accommodationId: string) {
  const queryClient = useQueryClient();
  const { id: hostId } = useCurrentHost();
  const refreshOnNotFound =
    useInvalidateAccommodationOnNotFound(accommodationId);

  return useMutation({
    meta: { hostId },
    mutationFn: (body: UpdateAccommodationRequest) =>
      apiRequest<Accommodation>(accommodationPath(accommodationId), {
        method: 'PATCH',
        body,
      }),
    onSuccess: async (accommodation) => {
      // Another host may have signed in since; never write into their cache.
      const session = queryClient.getQueryData<Host | null>(
        queryKeys.hostSession,
      );

      if (session?.id === hostId) {
        const key = queryKeys.host.accommodation(hostId, accommodationId);

        // A fetch that started before the save would land afterwards with
        // pre-save data and overwrite it.
        await queryClient.cancelQueries({ queryKey: key, exact: true });
        queryClient.setQueryData(key, accommodation);
      }

      return invalidateAccommodationList(queryClient, hostId);
    },
    onError: refreshOnNotFound,
  });
}

/**
 * Soft delete. The detail entry is left in place: removing it while the page
 * is still mounted would refetch it straight into a 404. The caller drops it
 * with `forgetAccommodation` once it has navigated away.
 */
export function useDeleteAccommodation(accommodationId: string) {
  const queryClient = useQueryClient();
  const { id: hostId } = useCurrentHost();
  const refreshOnNotFound =
    useInvalidateAccommodationOnNotFound(accommodationId);

  return useMutation({
    meta: { hostId },
    mutationFn: () =>
      apiRequest<undefined>(accommodationPath(accommodationId), {
        method: 'DELETE',
      }),
    onSuccess: () => invalidateAccommodationList(queryClient, hostId),
    onError: refreshOnNotFound,
  });
}

export function useForgetAccommodation() {
  const queryClient = useQueryClient();
  const { id: hostId } = useCurrentHost();

  return (accommodationId: string) =>
    queryClient.removeQueries({
      queryKey: queryKeys.host.accommodation(hostId, accommodationId),
      exact: true,
    });
}
