import { apiRequest } from '@/api/client';

export interface Invitation<T> {
  token: string | null;
  exchange?: Promise<T>;
}

/**
 * Holds the token from a public link (`/<path>#token=…`) in memory only, and
 * exchanges it for the actor's HttpOnly cookie.
 */
export function createInvitationStore<T>({
  path,
  exchangePath,
}: {
  /** Bare link path, such as `/guest`. */
  path: string;
  /** Session exchange endpoint, such as `/public/sessions/guest`. */
  exchangePath: string;
}) {
  let invitation: Invitation<T> | undefined;
  const bare = new RegExp(`^${path}/?$`);

  return {
    /**
     * Called before router initialization, so the fragment never enters
     * router history.
     */
    capture: () => {
      if (!bare.test(window.location.pathname)) return;
      const fragment = window.location.hash;
      if (!fragment) return;
      const token = new URLSearchParams(fragment.slice(1)).get('token');
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname + window.location.search,
      );
      invitation = token ? { token } : undefined;
    },

    current: () => {
      return invitation;
    },

    /** One request per invitation, including StrictMode's effect replay. */
    exchange: async (value: Invitation<T>) => {
      if (value.exchange) return value.exchange;
      if (!value.token) throw new Error('Invitation unavailable');
      value.exchange = apiRequest<T>(exchangePath, {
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
    },

    clear: () => {
      if (invitation) invitation.token = null;
      invitation = undefined;
    },
  };
}
