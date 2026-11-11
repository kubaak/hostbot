import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import type { Booking } from '@/api/types';
import { useCurrentHost } from '@/app/current-host';

export function useBookings() {
  const { id: hostId } = useCurrentHost();

  return useQuery({
    queryKey: queryKeys.host.bookings(hostId),
    queryFn: ({ signal }) => apiRequest<Booking[]>('/bookings', { signal }),
  });
}
