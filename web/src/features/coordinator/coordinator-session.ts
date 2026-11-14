import { createInvitationStore } from '@/lib/public-invitation';
import type { CoordinatorSession } from '@/api/types';

const store = createInvitationStore<CoordinatorSession>({
  path: '/coordinator',
  exchangePath: '/public/sessions/coordinator',
});

export const captureCoordinatorInvitation = store.capture;
export const currentCoordinatorInvitation = store.current;
export const exchangeCoordinatorInvitation = store.exchange;
export const clearCoordinatorInvitation = store.clear;
