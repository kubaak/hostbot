import { useRef, useState, useSyncExternalStore } from 'react';
import { apiRequest } from '@/api/client';
import type { InvitationStore } from './public-invitation';
import { useInvitationExchange } from './use-invitation-exchange';

export function usePublicSession<T>({
  invitations,
  hasIdentity,
  routeFor,
  sessionPath,
  onEnd,
}: {
  invitations: InvitationStore<T>;
  hasIdentity: boolean;
  routeFor: (session: T) => string;
  sessionPath: string;
  onEnd?: () => void | Promise<void>;
}) {
  const [ended, setEnded] = useState(false);
  const [ending, setEnding] = useState(false);
  const [endError, setEndError] = useState<unknown>(null);
  const endInFlight = useRef(false);
  const exchange = useInvitationExchange(
    invitations,
    !hasIdentity && !ended,
    routeFor,
  );

  async function endSession() {
    if (endInFlight.current) return;
    endInFlight.current = true;
    setEnding(true);
    setEndError(null);
    // Hide the session immediately, even if clearing its cookie fails.
    setEnded(true);
    try {
      await onEnd?.();
      // Writes still in flight don't hold this up: their late results land
      // in a page that no longer shows the session.
      await invitations.end((signal) =>
        apiRequest(sessionPath, { method: 'DELETE', signal }),
      );
    } catch (cause) {
      setEndError(cause);
    } finally {
      endInFlight.current = false;
      setEnding(false);
    }
  }

  return { ended, ending, endError, endSession, exchange };
}

/**
 * Changes whenever a new link is captured. Key the bare route's page by it, so
 * a link pasted into the same tab (even after the session ended) starts over.
 */
export function useInvitationGeneration<T>(invitations: InvitationStore<T>) {
  return useSyncExternalStore(invitations.subscribe, invitations.generation);
}
