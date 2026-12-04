import type { GuestRegistration } from '@/api/types';
import { cn } from '@/lib/cn';
import { strings } from '@/locales';

/** Registration status of one guest slot, shown to hosts and coordinators. */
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
