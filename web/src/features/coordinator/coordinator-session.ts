import { createInvitationStore } from '@/lib/public-invitation';
import { hasIdField } from '@/lib/public-context';
import type { CoordinatorSession } from '@/api/types';

export const coordinatorInvitations = createInvitationStore<CoordinatorSession>(
  {
    path: '/coordinator',
    exchangePath: '/public/sessions/coordinator',
    isSession: hasIdField('bookingId'),
  },
);
