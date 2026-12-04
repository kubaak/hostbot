import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import type { InvitationStore } from './public-invitation';

/**
 * Exchanges the captured invitation for the actor's cookie while `enabled`,
 * then replaces navigation with `routeFor(session)`. `routeFor` must be
 * stable (define it at module level).
 *
 * The invitation is read once, on mount. Key the page by
 * `useInvitationGeneration`, so a new link remounts it. Clearing the store
 * after a successful exchange then doesn't re-run the exchange with nothing
 * to exchange, which would report lost access while the route changes.
 */
export function useInvitationExchange<T>(
  store: InvitationStore<T>,
  enabled: boolean,
  routeFor: (session: T) => string,
) {
  const navigate = useNavigate();
  const [invitation] = useState(store.current);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    async function exchange() {
      try {
        const session = await store.exchange(invitation);
        try {
          if (active) await navigate(routeFor(session), { replace: true });
        } finally {
          // Clear even if this effect was torn down meanwhile, so a later
          // visit to the bare route cannot reuse the resolved exchange.
          store.clear(invitation);
        }
      } catch (cause) {
        if (active) setError(cause);
      }
    }
    void exchange();
    return () => {
      active = false;
    };
  }, [store, enabled, invitation, navigate, routeFor, attempt]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((value) => value + 1);
  }, []);

  return { error, retry };
}
