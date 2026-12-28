import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { isApiError } from '@/api/errors';
import type { BookingDetail } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button-variants';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { formatStay } from '@/lib/dates';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import { useBooking } from './api';
import { leadGuestName } from './booking-form';
import { CoordinatorAccessSection } from './CoordinatorAccessSection';
import { EditBookingForm } from './EditBookingForm';
import { GuestLinkSection } from './GuestLinkSection';
import { GuestRegistrationsSection } from './GuestRegistrationsSection';
import { StatusBadge } from './StatusBadge';

export function BookingDetailPage() {
  const text = strings.bookings;
  useDocumentTitle(text.edit.title);

  const { bookingId = '' } = useParams();
  const booking = useBooking(bookingId);

  const backLink = (
    <Link
      to="/app/bookings"
      className={buttonVariants({ variant: 'secondary' })}
    >
      {text.backToBookings}
    </Link>
  );

  // A failed background refetch keeps the data, so only a missing booking
  // replaces the page. Otherwise a draft or one-time link would be lost.
  if (booking.data === undefined) {
    if (!booking.isError) return <LoadingState />;

    // A malformed ID is a 400 and an unknown or foreign one a 404.
    if (
      isApiError(booking.error, 'notFound') ||
      isApiError(booking.error, 'validation')
    ) {
      return (
        <EmptyState
          title={text.detail.notFoundTitle}
          description={text.detail.notFoundDescription}
          action={backLink}
        />
      );
    }

    return (
      <ErrorState
        error={booking.error}
        onRetry={() => void booking.refetch()}
      />
    );
  }

  const reload = async () => (await booking.refetch()).isSuccess;

  return (
    <>
      <PageHeader title={text.detail.title} actions={backLink} />

      <BookingDetailBody
        key={bookingId}
        bookingId={bookingId}
        booking={booking.data}
        isError={booking.isError}
        error={booking.error}
        onRefetch={() => void booking.refetch()}
        onReload={reload}
      />
    </>
  );
}

/**
 * Keyed by the route's booking ID, so navigating between bookings starts with
 * fresh form drafts, links and mutation state rather than reusing the last one.
 */
function BookingDetailBody({
  bookingId,
  booking,
  isError,
  error,
  onRefetch,
  onReload,
}: {
  bookingId: string;
  booking: BookingDetail;
  isError: boolean;
  error: unknown;
  onRefetch: () => void;
  onReload: () => Promise<boolean>;
}) {
  const text = strings.bookings;

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      {isError && <ErrorState error={error} onRetry={onRefetch} />}
      <BookingSummary booking={booking} />

      {booking.status === 'open' ? (
        <EditBookingForm
          bookingId={bookingId}
          booking={booking}
          onReload={onReload}
        />
      ) : (
        <Alert variant="info" title={text.edit.notEditable} />
      )}

      <CoordinatorAccessSection bookingId={bookingId} booking={booking} />
      <GuestLinkSection bookingId={bookingId} booking={booking} />
      <GuestRegistrationsSection bookingId={bookingId} booking={booking} />
    </div>
  );
}

function BookingSummary({ booking }: { booking: BookingDetail }) {
  const text = strings.bookings;

  return (
    <section
      aria-label={text.detail.summary}
      className="rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      <dl className="grid gap-4 text-sm sm:grid-cols-2">
        <SummaryItem label={text.detail.accommodation}>
          {booking.accommodationName}
        </SummaryItem>
        <SummaryItem label={text.detail.stay}>
          {formatStay(booking.checkIn, booking.checkOut)}
        </SummaryItem>
        <SummaryItem label={text.detail.leadGuest}>
          {leadGuestName(booking.leadGuest)}
        </SummaryItem>
        <SummaryItem label={text.detail.status}>
          <StatusBadge status={booking.status} />
        </SummaryItem>
        <SummaryItem label={text.detail.reference}>
          {booking.externalReference ?? (
            <span className="text-stone-500">{text.noReference}</span>
          )}
        </SummaryItem>
        <SummaryItem label={text.detail.guests}>
          {text.detail.guestsSubmitted(
            booking.submittedGuestCount,
            booking.guestCount,
          )}
        </SummaryItem>
      </dl>
    </section>
  );
}

function SummaryItem({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div>
      <dt className="text-stone-600">{label}</dt>
      <dd className="mt-0.5 font-medium">{children}</dd>
    </div>
  );
}
