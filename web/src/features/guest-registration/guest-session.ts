import type { GuestSession } from '@/api/types';
import { createInvitationStore } from '@/lib/public-invitation';
import { hasIdField } from '@/lib/public-context';

export const guestInvitations = createInvitationStore<GuestSession>({
  path: '/guest',
  exchangePath: '/public/sessions/guest',
  isSession: hasIdField('bookingId'),
});
