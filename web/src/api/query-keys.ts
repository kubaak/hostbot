/**
 * Private host data is keyed `['host', hostId, ...]`, so one host's cache
 * entries can never be read as another's, and ending a session can drop all of
 * it in one call. The session itself lives outside that prefix.
 */
export const queryKeys = {
  hostSession: ['host-session'] as const,
  host: {
    all: ['host'] as const,
    accommodations: (hostId: string) =>
      ['host', hostId, 'accommodations'] as const,
    bookings: (hostId: string) => ['host', hostId, 'bookings'] as const,
    /** Nested under `bookings`, so invalidating the list covers details too. */
    booking: (hostId: string, bookingId: string) =>
      ['host', hostId, 'bookings', bookingId] as const,
    guest: (hostId: string, bookingId: string, guestId: string) =>
      ['host', hostId, 'bookings', bookingId, 'guests', guestId] as const,
  },
};
