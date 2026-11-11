import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import type { Accommodation, CreateAccommodationRequest } from '@/api/types';
import { useCurrentHost } from '@/app/current-host';

/** Active accommodations only; the API hides soft-deleted ones. */
export function useAccommodations() {
  const { id: hostId } = useCurrentHost();

  return useQuery({
    queryKey: queryKeys.host.accommodations(hostId),
    queryFn: ({ signal }) =>
      apiRequest<Accommodation[]>('/accommodations', { signal }),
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
