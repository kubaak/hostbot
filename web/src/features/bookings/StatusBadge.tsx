import type { BookingStatus } from '@/api/types';
import { cn } from '@/lib/cn';
import { strings } from '@/locales';

const statusStyles: Record<BookingStatus, string> = {
  open: 'bg-primary-subtle text-teal-900 ring-teal-200',
  completed: 'bg-stone-100 text-stone-700 ring-stone-200',
  cancelled: 'bg-red-50 text-red-800 ring-red-200',
};

/** Status is always written out; color is only a secondary cue. */
export function StatusBadge({ status }: { status: BookingStatus }) {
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
