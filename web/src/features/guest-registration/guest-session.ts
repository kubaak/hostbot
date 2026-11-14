import { createInvitationStore } from '@/lib/public-invitation';

const store = createInvitationStore<{ guestId: string }>({
  path: '/guest',
  exchangePath: '/public/sessions/guest',
});

export const captureGuestInvitation = store.capture;
export const currentGuestInvitation = store.current;
export const exchangeGuestInvitation = store.exchange;
export const clearGuestInvitation = store.clear;
