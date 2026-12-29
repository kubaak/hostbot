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

/**
 * The lead guest, then the extra guests registered so far, then how many the
 * guest count still leaves room for (ADR 0004). There are no placeholder
 * rows: a missing guest has no registration yet.
 */
export function GuestRegistrationsSection({
  bookingId,
  booking,
}: {
  bookingId: string;
  booking: BookingDetail;
}) {
  const text = strings.bookings.guests;
  const release = useReleaseGuestRegistration(bookingId);
  const [released, setReleased] = useState(false);
  const open = booking.status === 'open';
  // The lead guest takes one place.
  const missing = booking.guestCount - 1 - booking.guestRegistrations.length;

  const releaseFailure = release.isError
    ? describeAccessError(release.error)
    : null;

  return (
    <section
      aria-labelledby="guest-registrations-title"
      className="rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      <h2 id="guest-registrations-title" className="text-lg font-semibold">
        {text.title}
      </h2>

      <div className="mt-4 flex flex-col gap-3">
        {releaseFailure && (
          <Alert
            variant="error"
            title={releaseFailure.summary}
            details={releaseFailure.details}
          />
        )}
        {released && <Alert variant="success" title={text.released} />}
      </div>

      <ul className="mt-4 flex flex-col gap-3">
        <LeadGuestRow bookingId={bookingId} lead={booking.leadGuest} />
        {/* The lead guest is guest 1, so the extra guests start at 2. */}
        {booking.guestRegistrations.map((registration, index) => (
          <GuestRow
            key={registration.id}
            bookingId={bookingId}
            registration={registration}
            number={index + 2}
            release={
              open
                ? {
                    isPending:
                      release.isPending &&
                      release.variables === registration.id,
                    onRelease: () => {
                      setReleased(false);
                      release.mutate(registration.id, {
                        onSuccess: () => setReleased(true),
                      });
                    },
                  }
                : undefined
            }
          />
        ))}
      </ul>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <p className="text-sm text-stone-700">
          {missing > 0 ? text.missing(missing) : text.allRegistered}
        </p>
        {open && missing > 0 && (
          <Link
            className="text-primary underline"
            to={`/app/bookings/${encodeURIComponent(bookingId)}/guests/new`}
          >
            {text.addGuest}
          </Link>
        )}
      </div>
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
      status={lead.status}
      submittedAt={lead.submittedAt}
      author={lead.author}
      editPath={`/app/bookings/${encodeURIComponent(bookingId)}/lead-guest`}
    />
  );
}

function GuestRow({
  bookingId,
  registration,
  number,
  release,
}: {
  bookingId: string;
  registration: GuestRegistration;
  number: number;
  release?: { isPending: boolean; onRelease: () => void };
}) {
  return (
    <RegistrationRow
      title={strings.bookings.guests.slot(number)}
      name={guestName(registration)}
      status="submitted"
      submittedAt={registration.submittedAt}
      author={registration.author}
      editPath={`/app/bookings/${encodeURIComponent(bookingId)}/guests/${encodeURIComponent(registration.id)}`}
      release={release}
    />
  );
}

function RegistrationRow({
  title,
  name,
  status,
  submittedAt,
  author,
  editPath,
  release,
}: {
  title: string;
  name: string;
  status: LeadGuest['status'];
  submittedAt?: string;
  author?: GuestRegistration['author'];
  editPath: string;
  /** Left out when the registration can't be released. */
  release?: { isPending: boolean; onRelease: () => void };
}) {
  const text = strings.bookings.guests;

  return (
    <li className="rounded-md border border-stone-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium">{title}</h3>
          <p className="text-sm text-stone-700">{name}</p>
          {submittedAt && (
            <p className="text-sm text-stone-600">
              {text.submittedAt}: {formatDateTime(submittedAt)}
            </p>
          )}
          {author && (
            <p className="text-sm text-stone-600">{text.author[author]}</p>
          )}
        </div>
        <GuestStatusBadge status={status} />
      </div>

      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
        <Link className="text-primary underline" to={editPath}>
          {strings.guest.viewEdit}
        </Link>
        {release && (
          <ConfirmAction
            label={text.release}
            pendingLabel={text.releasing}
            message={text.releaseConfirm}
            confirmLabel={text.releaseConfirmAction}
            pending={release.isPending}
            variant="danger"
            onConfirm={release.onRelease}
          />
        )}
      </div>
    </li>
  );
}
