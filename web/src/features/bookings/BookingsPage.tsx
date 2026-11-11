import type { Booking, BookingStatus } from '@/api/types';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { cn } from '@/lib/cn';
import { formatStay } from '@/lib/dates';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import { useBookings } from './api';

/** Latest check-in first. `YYYY-MM-DD` strings sort correctly as text. */
function byCheckInDescending(a: Booking, b: Booking): number {
  return b.checkIn.localeCompare(a.checkIn);
}

export function BookingsPage() {
  const text = strings.bookings;
  useDocumentTitle(text.title);

  const bookings = useBookings();

  return (
    <>
      <PageHeader title={text.title} />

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
                  {formatStay(booking.checkIn, booking.checkOut)}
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
                {formatStay(booking.checkIn, booking.checkOut)}
              </p>
              <StatusBadge status={booking.status} />
            </div>
            <p className="mt-1 text-sm text-stone-700">
              {booking.accommodationName}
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

const statusStyles: Record<BookingStatus, string> = {
  open: 'bg-primary-subtle text-teal-900 ring-teal-200',
  completed: 'bg-stone-100 text-stone-700 ring-stone-200',
  cancelled: 'bg-red-50 text-red-800 ring-red-200',
};

/** Status is always written out; color is only a secondary cue. */
function StatusBadge({ status }: { status: BookingStatus }) {
  return (
    <span
      className={cn(
        'inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        statusStyles[status],
      )}
    >
      {strings.bookings.status[status]}
    </span>
  );
}
