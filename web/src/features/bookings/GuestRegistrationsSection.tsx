import { useState } from 'react';
import { Link } from 'react-router';
import { isApiError } from '@/api/errors';
import type { BookingDetail, GuestRegistration } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { ConfirmAction } from '@/components/ui/confirm-action';
import { cn } from '@/lib/cn';
import { strings } from '@/locales';
import { guestName } from './booking-form';
import { useGenerateGuestToken, useRevokeGuestAccess } from './api';
import { describeAccessError } from './access-errors';
import { IssueLinkError } from './LinkUnavailableAlert';
import { TokenLinkPanel } from './TokenLinkPanel';

function formatDateTime(value: string): string {
  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

export function GuestStatusBadge({
  status,
}: {
  status: GuestRegistration['status'];
}) {
  return (
    <span
      className={cn(
        'inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        status === 'submitted'
          ? 'bg-primary-subtle text-teal-900 ring-teal-200'
          : 'bg-stone-100 text-stone-700 ring-stone-200',
      )}
    >
      {strings.bookings.guests.status[status]}
    </span>
  );
}

export function GuestRegistrationsSection({
  bookingId,
  booking,
}: {
  bookingId: string;
  booking: BookingDetail;
}) {
  const text = strings.bookings.guests;

  return (
    <section
      aria-labelledby="guest-registrations-title"
      className="rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      <h2 id="guest-registrations-title" className="text-lg font-semibold">
        {text.title}
      </h2>

      {booking.guestRegistrations.length === 0 ? (
        <p className="mt-3 text-sm text-stone-600">{text.empty}</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {booking.guestRegistrations.map((registration, index) => (
            <GuestRow
              key={registration.id}
              bookingId={bookingId}
              booking={booking}
              registration={registration}
              number={index + 1}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function GuestRow({
  bookingId,
  booking,
  registration,
  number,
}: {
  bookingId: string;
  booking: BookingDetail;
  registration: GuestRegistration;
  number: number;
}) {
  const text = strings.bookings.guests;
  const generate = useGenerateGuestToken(bookingId);
  const revoke = useRevokeGuestAccess(bookingId);

  // One-time token: component state only.
  const [token, setToken] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);

  // Generate and revoke race if they overlap, so only one may run at a time.
  const busy = generate.isPending || revoke.isPending;

  const name = guestName(registration);
  const revokeFailure = revoke.isError
    ? isApiError(revoke.error, 'notFound')
      ? { summary: text.nothingToRevoke, details: [] as string[] }
      : describeAccessError(revoke.error)
    : null;

  return (
    <li className="rounded-md border border-stone-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium">{text.slot(number)}</h3>
          <p className="text-sm text-stone-700">{name ?? text.unnamed}</p>
          {registration.submittedAt && (
            <p className="text-sm text-stone-600">
              {text.submittedAt}: {formatDateTime(registration.submittedAt)}
            </p>
          )}
        </div>
        <GuestStatusBadge status={registration.status} />
      </div>

      <div className="mt-3 flex flex-col gap-3">
        {generate.isError && <IssueLinkError error={generate.error} />}
        {revokeFailure && (
          <Alert
            variant="error"
            title={revokeFailure.summary}
            details={revokeFailure.details}
          />
        )}
        {revoked && <Alert variant="success" title={text.revoked} />}

        {token && (
          <TokenLinkPanel
            key={token}
            kind="guest"
            token={token}
            focusOnMount
            onDismiss={() => setToken(null)}
          />
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
          <Link
            className="text-primary underline"
            to={`/app/bookings/${encodeURIComponent(bookingId)}/guests/${encodeURIComponent(registration.id)}`}
          >
            {strings.guest.viewEdit}
          </Link>
          {booking.status === 'open' && (
            <ConfirmAction
              label={text.generate}
              pendingLabel={text.generating}
              message={text.generateConfirm}
              confirmLabel={text.generateConfirmAction}
              pending={generate.isPending}
              disabled={busy}
              variant="primary"
              onConfirm={() => {
                setRevoked(false);
                revoke.reset();
                generate.mutate(registration.id, {
                  onSuccess: (response) => {
                    setToken(response.guestToken);
                    generate.reset();
                  },
                });
              }}
            />
          )}
          <ConfirmAction
            label={text.revoke}
            pendingLabel={text.revoking}
            message={text.revokeConfirm}
            confirmLabel={text.revokeConfirmAction}
            pending={revoke.isPending}
            disabled={busy}
            variant="danger"
            onConfirm={() => {
              setRevoked(false);
              generate.reset();
              revoke.mutate(registration.id, {
                onSuccess: () => {
                  setToken(null);
                  setRevoked(true);
                },
              });
            }}
          />
        </div>
      </div>
    </li>
  );
}
