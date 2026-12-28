import { Link } from 'react-router';
import type { Booking } from '@/api/types';
import { buttonVariants } from '@/components/ui/button-variants';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { formatStay } from '@/lib/dates';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import { useBookings } from './api';
import { leadGuestName } from './booking-form';
import { StatusBadge } from './StatusBadge';

/** Latest check-in first. `YYYY-MM-DD` strings sort correctly as text. */
function byCheckInDescending(a: Booking, b: Booking): number {
  return b.checkIn.localeCompare(a.checkIn);
}

export function BookingsPage() {
  const text = strings.bookings;
  useDocumentTitle(text.title);

  const bookings = useBookings();

  const newLink = (
    <Link to="/app/bookings/new" className={buttonVariants()}>
      {text.newBooking}
    </Link>
  );

  return (
    <>
      <PageHeader title={text.title} actions={newLink} />

      {bookings.isPending ? (
        <LoadingState />
      ) : bookings.isError ? (
        <ErrorState
          error={bookings.error}
          onRetry={() => void bookings.refetch()}
        />
      ) : bookings.data.length === 0 ? (
        <EmptyState
          title={text.emptyTitle}
          description={text.emptyDescription}
          action={newLink}
        />
      ) : (
        <BookingList bookings={[...bookings.data].sort(byCheckInDescending)} />
      )}
    </>
  );
}

function BookingList({ bookings }: { bookings: Booking[] }) {
  const text = strings.bookings;

  return (
    <>
      {/* Table from md up, cards below. */}
      <div className="hidden overflow-hidden rounded-lg border border-stone-200 bg-white shadow-sm md:block">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-stone-200 bg-stone-50 text-stone-600">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">
                {text.columns.stay}
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                {text.columns.leadGuest}
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                {text.columns.accommodation}
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                {text.columns.reference}
              </th>
              <th scope="col" className="px-4 py-3 text-right font-medium">
                {text.columns.guests}
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                {text.columns.status}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-200">
            {bookings.map((booking) => (
              <tr key={booking.id}>
                <td className="px-4 py-3 font-medium whitespace-nowrap">
                  <Link
                    to={`/app/bookings/${booking.id}`}
                    className="text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                  >
                    {formatStay(booking.checkIn, booking.checkOut)}
                  </Link>
                </td>
                <td className="px-4 py-3 text-stone-700">
                  {leadGuestName(booking.leadGuest)}
                </td>
                <td className="px-4 py-3 text-stone-700">
                  {booking.accommodationName}
                </td>
                <td className="px-4 py-3 text-stone-700">
                  {booking.externalReference ?? (
                    <span className="text-stone-500">{text.noReference}</span>
                  )}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">
                  {booking.guestCount}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={booking.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="flex flex-col gap-3 md:hidden">
        {bookings.map((booking) => (
          <li
            key={booking.id}
            className="rounded-lg border border-stone-200 bg-white p-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <p className="font-medium">
                <Link
                  to={`/app/bookings/${booking.id}`}
                  className="text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                >
                  {formatStay(booking.checkIn, booking.checkOut)}
                </Link>
              </p>
              <StatusBadge status={booking.status} />
            </div>
            <p className="mt-1 text-sm text-stone-700">
              {leadGuestName(booking.leadGuest)} · {booking.accommodationName}
            </p>
            <p className="mt-1 text-sm text-stone-600">
              {booking.externalReference ?? text.noReference} ·{' '}
              {text.columns.guests}: {booking.guestCount}
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
