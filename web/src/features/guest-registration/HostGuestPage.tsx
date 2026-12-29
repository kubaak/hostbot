import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { apiRequest } from '@/api/client';
import { queryKeys } from '@/api/query-keys';
import { isApiError } from '@/api/errors';
import type {
  GuestInput,
  GuestRegistration,
  GuestSaveBody,
  Host,
  LeadGuest,
} from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { useCurrentHost } from '@/app/current-host';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { PageHeader } from '@/components/ui/page-header';
import { useBooking } from '@/features/bookings/api';
import { formatStay } from '@/lib/dates';
import { useDocumentTitle } from '@/lib/use-document-title';
import { GuestForm } from './GuestForm';
import { guestText as text } from './text';
import { strings } from '@/locales';

/**
 * The host's editor for one registration: an extra guest's, or with `lead`
 * the lead guest's, whose name is known before its details.
 */
export function HostGuestPage({ lead = false }: { lead?: boolean }) {
  const title = lead ? text.leadTitle : text.title;
  useDocumentTitle(title);
  const { bookingId = '', guestId = '' } = useParams();
  // Set by the add page when it hands over the registration it just added.
  const added = (useLocation().state as { added?: boolean } | null)?.added;
  const { id: hostId } = useCurrentHost();
  const client = useQueryClient();
  const booking = useBooking(bookingId);
  const key = lead
    ? queryKeys.host.leadGuest(hostId, bookingId)
    : queryKeys.host.guest(hostId, bookingId, guestId);
  const path = lead
    ? `/bookings/${encodeURIComponent(bookingId)}/lead-guest`
    : `/bookings/${encodeURIComponent(bookingId)}/guests/${encodeURIComponent(guestId)}`;
  const guest = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      apiRequest<GuestRegistration | LeadGuest>(path, { signal }),
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (isApiError(guest.error, 'notFound')) {
      void client.invalidateQueries({
        queryKey: queryKeys.host.booking(hostId, bookingId),
        exact: true,
      });
    }
  }, [guest.error, client, hostId, bookingId]);
  const save = useMutation({
    meta: { hostId },
    gcTime: 0,
    mutationFn: (body: GuestSaveBody) =>
      apiRequest<GuestRegistration | LeadGuest>(path, {
        method: 'PUT',
        body,
      }),
    onError: async (error) => {
      if (isApiError(error, 'notFound')) {
        await client.invalidateQueries({
          queryKey: queryKeys.host.booking(hostId, bookingId),
          exact: true,
        });
      }
    },
    onSuccess: async (updated) => {
      if (client.getQueryData<Host>(queryKeys.hostSession)?.id !== hostId)
        return;
      await client.cancelQueries({ queryKey: key, exact: true });
      if (client.getQueryData<Host>(queryKeys.hostSession)?.id !== hostId)
        return;
      client.setQueryData(key, updated);
      await client.invalidateQueries({
        queryKey: queryKeys.host.booking(hostId, bookingId),
        exact: true,
      });
    },
  });
  return (
    <div className="flex max-w-xl flex-col gap-6">
      <PageHeader
        title={title}
        actions={
          <Link to={`/app/bookings/${encodeURIComponent(bookingId)}`}>
            {text.back}
          </Link>
        }
      />
      {!booking.data || !guest.data ? (
        booking.isError || guest.isError ? (
          <ErrorState
            error={booking.error ?? guest.error}
            onRetry={() => {
              void booking.refetch();
              void guest.refetch();
            }}
          />
        ) : (
          <LoadingState />
        )
      ) : (
        <>
          <section aria-label={text.stay}>
            <h2 className="font-semibold">{booking.data.accommodationName}</h2>
            <p>{formatStay(booking.data.checkIn, booking.data.checkOut)}</p>
          </section>
          {added && (
            <Alert variant="success" title={strings.bookings.guests.added} />
          )}
          {guest.isError && (
            <ErrorState
              error={guest.error}
              onRetry={() => void guest.refetch()}
            />
          )}
          <GuestForm
            key={`${hostId}/${bookingId}/${lead ? 'lead' : guestId}`}
            details={guest.data.details}
            name={leadGuestName(guest.data)}
            version={guest.data.updatedAt ?? null}
            readOnly={booking.data.status !== 'open'}
            onReload={async () => {
              const [bookingResult, guestResult] = await Promise.all([
                booking.refetch(),
                guest.refetch(),
              ]);
              const failed = [bookingResult, guestResult].find(
                (result) => result.isError,
              );
              if (failed) throw failed.error;
              return guestResult.data && (guestResult.data.updatedAt ?? null);
            }}
            onSave={async (body, expectedUpdatedAt) => {
              // A guest save after the draft's base gets a 409 and the review
              // flow, instead of being silently overwritten.
              const updated = await save.mutateAsync({
                ...body,
                expectedUpdatedAt,
              });
              save.reset();
              return updated.updatedAt ?? null;
            }}
          />
        </>
      )}
    </div>
  );
}

export function HostLeadGuestPage() {
  return <HostGuestPage lead />;
}

/**
 * The host adds a registration for a guest who can't use the guest link,
 * up to the guest count (ADR 0004). Once added, the page hands over to the
 * new registration's editor, so a further save is a correction.
 */
export function HostNewGuestPage() {
  useDocumentTitle(text.newTitle);
  const { bookingId = '' } = useParams();
  const { id: hostId } = useCurrentHost();
  const client = useQueryClient();
  const navigate = useNavigate();
  const booking = useBooking(bookingId);
  const bookingPath = `/app/bookings/${encodeURIComponent(bookingId)}`;
  const add = useMutation({
    meta: { hostId },
    gcTime: 0,
    mutationFn: (body: GuestInput) =>
      apiRequest<GuestRegistration>(
        `/bookings/${encodeURIComponent(bookingId)}/guests`,
        { method: 'POST', body },
      ),
    // A full booking or lost access changes what the booking shows.
    onSettled: () =>
      client.invalidateQueries({
        queryKey: queryKeys.host.booking(hostId, bookingId),
        exact: true,
      }),
  });

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <PageHeader
        title={text.newTitle}
        actions={<Link to={bookingPath}>{text.back}</Link>}
      />
      {!booking.data ? (
        booking.isError ? (
          <ErrorState
            error={booking.error}
            onRetry={() => void booking.refetch()}
          />
        ) : (
          <LoadingState />
        )
      ) : (
        <>
          <section aria-label={text.stay}>
            <h2 className="font-semibold">{booking.data.accommodationName}</h2>
            <p>{formatStay(booking.data.checkIn, booking.data.checkOut)}</p>
          </section>
          <GuestForm
            key={`${hostId}/${bookingId}/new`}
            readOnly={booking.data.status !== 'open'}
            onSave={async (body) => {
              const registration = await add.mutateAsync(body);
              if (
                client.getQueryData<Host>(queryKeys.hostSession)?.id !== hostId
              )
                return;
              client.setQueryData(
                queryKeys.host.guest(hostId, bookingId, registration.id),
                registration,
              );
              void navigate(
                `${bookingPath}/guests/${encodeURIComponent(registration.id)}`,
                { replace: true, state: { added: true } },
              );
            }}
          />
        </>
      )}
    </div>
  );
}

/** The lead guest's stored name, which its form starts from. */
function leadGuestName(registration: GuestRegistration | LeadGuest) {
  return 'firstName' in registration
    ? { surname: registration.lastName, givenNames: registration.firstName }
    : undefined;
}
