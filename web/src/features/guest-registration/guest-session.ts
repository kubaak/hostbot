import { apiRequest } from '@/api/client';

interface Invitation {
  token: string | null;
  exchange?: Promise<{ guestId: string }>;
}
let invitation: Invitation | undefined;

/** Called before router initialization; fragments never enter router history. */
export function captureGuestInvitation() {
  if (!/^\/guest\/?$/.test(window.location.pathname)) return;
  const fragment = window.location.hash;
  if (!fragment) return;
  const token = new URLSearchParams(fragment.slice(1)).get('token');
  window.history.replaceState(
    window.history.state,
    '',
    window.location.pathname + window.location.search,
  );
  invitation = token ? { token } : undefined;
}

export function currentGuestInvitation() {
  return invitation;
}

/** One request per invitation, including StrictMode's effect replay. */
export async function exchangeGuestInvitation(value: Invitation) {
  if (value.exchange) return value.exchange;
  if (!value.token) throw new Error('Guest invitation unavailable');
  value.exchange = apiRequest<{ guestId: string }>('/public/sessions/guest', {
    method: 'POST',
    headers: { Authorization: `Bearer ${value.token}` },
  })
    .then((session) => {
      value.token = null;
      return session;
    })
    .catch((error: unknown) => {
      value.exchange = undefined;
      throw error;
    });
  return value.exchange;
}

export function clearGuestInvitation() {
  if (invitation) invitation.token = null;
  invitation = undefined;
}
