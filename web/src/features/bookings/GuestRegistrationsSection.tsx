import { useState } from 'react';
import { Link } from 'react-router';
import type { BookingDetail, GuestRegistration } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { ConfirmAction } from '@/components/ui/confirm-action';
import { GuestStatusBadge } from '@/components/GuestStatusBadge';
import { strings } from '@/locales';
import { guestName } from './booking-form';
import { useReleaseGuestRegistration } from './api';
import { describeAccessError } from '@/api/access-errors';

function formatDateTime(value: string): string {
  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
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
  const release = useReleaseGuestRegistration(bookingId);
  const [released, setReleased] = useState(false);

  const name = guestName(registration);
  const releaseFailure = release.isError
    ? describeAccessError(release.error)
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
          {registration.author && (
            <p className="text-sm text-stone-600">
              {text.author[registration.author]}
            </p>
          )}
        </div>
        <GuestStatusBadge status={registration.status} />
      </div>

      <div className="mt-3 flex flex-col gap-3">
        {releaseFailure && (
          <Alert
            variant="error"
            title={releaseFailure.summary}
            details={releaseFailure.details}
          />
        )}
        {released && registration.status === 'pending' && (
          <Alert variant="success" title={text.released} />
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
          <Link
            className="text-primary underline"
            to={`/app/bookings/${encodeURIComponent(bookingId)}/guests/${encodeURIComponent(registration.id)}`}
          >
            {strings.guest.viewEdit}
          </Link>
          {booking.status === 'open' && registration.status === 'submitted' && (
            <ConfirmAction
              label={text.release}
              pendingLabel={text.releasing}
              message={text.releaseConfirm}
              confirmLabel={text.releaseConfirmAction}
              pending={release.isPending}
              variant="danger"
              onConfirm={() => {
                setReleased(false);
                release.mutate(registration.id, {
                  onSuccess: () => setReleased(true),
                });
              }}
            />
          )}
        </div>
      </div>
    </li>
  );
}
