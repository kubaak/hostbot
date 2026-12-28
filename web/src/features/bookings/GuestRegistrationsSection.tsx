import { useState } from 'react';
import { Link } from 'react-router';
import type { BookingDetail, GuestRegistration, LeadGuest } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { ConfirmAction } from '@/components/ui/confirm-action';
import { GuestStatusBadge } from '@/components/GuestStatusBadge';
import { strings } from '@/locales';
import { guestName, leadGuestName } from './booking-form';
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

      <ul className="mt-4 flex flex-col gap-3">
        <LeadGuestRow bookingId={bookingId} lead={booking.leadGuest} />
        {/* The lead guest is guest 1, so the extra guests start at 2. */}
        {booking.guestRegistrations.map((registration, index) => (
          <GuestRow
            key={registration.id}
            bookingId={bookingId}
            booking={booking}
            registration={registration}
            number={index + 2}
          />
        ))}
      </ul>
    </section>
  );
}

/** Never released: the host corrects the lead guest instead (ADR 0003). */
function LeadGuestRow({
  bookingId,
  lead,
}: {
  bookingId: string;
  lead: LeadGuest;
}) {
  return (
    <RegistrationRow
      title={strings.bookings.guests.leadSlot}
      name={leadGuestName(lead)}
      registration={lead}
      editPath={`/app/bookings/${encodeURIComponent(bookingId)}/lead-guest`}
    />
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

  return (
    <RegistrationRow
      title={text.slot(number)}
      name={guestName(registration)}
      registration={registration}
      editPath={`/app/bookings/${encodeURIComponent(bookingId)}/guests/${encodeURIComponent(registration.id)}`}
      release={
        booking.status === 'open'
          ? {
              ...release,
              onRelease: (onSuccess) =>
                release.mutate(registration.id, { onSuccess }),
            }
          : undefined
      }
    />
  );
}

function RegistrationRow({
  title,
  name,
  registration,
  editPath,
  release,
}: {
  title: string;
  name: string | null;
  registration: Pick<GuestRegistration, 'status' | 'submittedAt' | 'author'>;
  editPath: string;
  /** Left out when the registration can't be released. */
  release?: {
    isPending: boolean;
    isError: boolean;
    error: unknown;
    onRelease: (onSuccess: () => void) => void;
  };
}) {
  const text = strings.bookings.guests;
  const [released, setReleased] = useState(false);

  const releaseFailure = release?.isError
    ? describeAccessError(release.error)
    : null;

  return (
    <li className="rounded-md border border-stone-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium">{title}</h3>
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
          <Link className="text-primary underline" to={editPath}>
            {strings.guest.viewEdit}
          </Link>
          {release && registration.status === 'submitted' && (
            <ConfirmAction
              label={text.release}
              pendingLabel={text.releasing}
              message={text.releaseConfirm}
              confirmLabel={text.releaseConfirmAction}
              pending={release.isPending}
              variant="danger"
              onConfirm={() => {
                setReleased(false);
                release.onRelease(() => setReleased(true));
              }}
            />
          )}
        </div>
      </div>
    </li>
  );
}
