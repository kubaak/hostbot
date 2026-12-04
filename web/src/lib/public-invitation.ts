import { apiRequest } from '@/api/client';
import { ApiError, isPublicAccessLost } from '@/api/errors';

export interface Invitation<T> {
  token: string | null;
  exchange?: Promise<T>;
}

/**
 * Requests in the store's queue (exchanges and the session clear) give up
 * after this long. They run one at a time, so a stalled one would otherwise
 * hold up every later link until the browser's own timeout.
 */
export const INVITATION_REQUEST_TIMEOUT_MS = 20_000;

/**
 * Runs `request` with a signal that aborts after the timeout. A timeout fails
 * as a network error, which keeps an exchange's token for a retry.
 */
async function withTimeout<R>(request: (signal: AbortSignal) => Promise<R>) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    INVITATION_REQUEST_TIMEOUT_MS,
  );
  try {
    return await request(controller.signal);
  } catch (error) {
    if (controller.signal.aborted) throw ApiError.network();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Holds the token from a public link (`/<path>#token=…`) in memory only, and
 * exchanges it for the actor's HttpOnly cookie.
 */
export type InvitationStore<T> = ReturnType<typeof createInvitationStore<T>>;

export function createInvitationStore<T>({
  path,
  exchangePath,
  isSession,
}: {
  /** Bare link path, such as `/guest`. */
  path: string;
  /** Session exchange endpoint, such as `/public/sessions/guest`. */
  exchangePath: string;
  /**
   * Checks the exchange response body. An unexpected body (for example a 204
   * from an older API during a deploy) fails as a server error and keeps the
   * token, since exchange doesn't consume it, so a retry can still succeed.
   */
  isSession: (body: unknown) => body is T;
}) {
  let invitation: Invitation<T> | undefined;
  const listeners = new Set<() => void>();
  // Serialize exchanges: an older response must not overwrite a newer cookie.
  let exchangeTail = Promise.resolve();
  const isBarePath = (pathname: string) =>
    pathname === path || pathname === `${path}/`;

  // Bumped on every captured link, so pages can start over for a new one.
  let generation = 0;
  const notify = () => listeners.forEach((listener) => listener());

  const capture = () => {
    if (!isBarePath(window.location.pathname)) return;
    const fragment = window.location.hash;
    if (!fragment) return;
    const token = new URLSearchParams(fragment.slice(1)).get('token');
    // Keeps the entry's state. A link pasted into the address bar creates an
    // entry with null state, as any fragment navigation does, so React Router
    // reports that POP without a delta. Only blockers use it; there are none.
    window.history.replaceState(
      window.history.state,
      '',
      window.location.pathname + window.location.search,
    );
    // A fragment without a token (an anchor, an edited hash) must not discard
    // a token kept for a retry.
    if (!token) return;
    invitation = { token };
    generation += 1;
    notify();
  };

  const clear = (value = invitation) => {
    if (value) value.token = null;
    // A late exchange must not discard a link captured in the meantime.
    if (value && invitation === value) {
      invitation = undefined;
      notify();
    }
  };

  return {
    /**
     * Called before router initialization, so the fragment never enters
     * router history.
     */
    capture,

    subscribe: (listener: () => void) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        // Fragment navigation fires popstate before hashchange. A capturing
        // listener on window runs before the router's own popstate listener,
        // so the router reads the location after the token is gone.
        window.addEventListener('popstate', capture, { capture: true });
        window.addEventListener('hashchange', capture);
      }
      // Also cover a fragment added while the route's lazy module was loading.
      capture();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          window.removeEventListener('popstate', capture, { capture: true });
          window.removeEventListener('hashchange', capture);
        }
      };
    },

    current: () => invitation,

    /** Counts captured links; changes only when a new link arrives. */
    generation: () => generation,

    /** One request per invitation, including StrictMode's effect replay. */
    exchange: async (value: Invitation<T> | undefined) => {
      if (value?.exchange) return value.exchange;
      // Reported like any other lost access, so the page shows one notice.
      if (!value?.token) throw new ApiError('notFound', 404);
      value.exchange = exchangeTail
        .then(() => {
          if (!value.token) throw new ApiError('notFound', 404);
          const token = value.token;
          return withTimeout((signal) =>
            apiRequest<unknown>(exchangePath, {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` },
              signal,
            }),
          );
        })
        .then((session) => {
          if (!isSession(session)) throw new ApiError('server', null);
          value.token = null;
          return session;
        })
        .catch((error: unknown) => {
          value.exchange = undefined;
          // A rejected link can't succeed later, so drop the token. Other
          // failures (network, rate limit) keep it for a retry.
          if (isPublicAccessLost(error)) value.token = null;
          throw error;
        });
      exchangeTail = value.exchange.then(
        () => undefined,
        () => undefined,
      );
      return value.exchange;
    },

    clear,

    /**
     * Drops the invitation and runs `clearCookie` once any exchange in flight
     * has finished, so a late exchange can't set the cookie again. An exchange
     * for a link captured later waits for `clearCookie` in turn. Pass the
     * signal to the request; it aborts after the timeout.
     */
    end: (clearCookie: (signal: AbortSignal) => Promise<unknown>) => {
      clear();
      const run = exchangeTail.then(() => withTimeout(clearCookie));
      exchangeTail = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    },
  };
}
