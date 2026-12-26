import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { apiRequest } from '@/api/client';
import { ApiError, isPublicAccessLost } from '@/api/errors';
import type {
  GuestInput,
  GuestRegistration,
  GuestSaveBody,
  GuestSession as GuestSessionBody,
  IsoDateTime,
  PublicGuestRegistration,
} from '@/api/types';
import {
  PublicAccessStatus,
  PublicSessionPage,
} from '@/components/PublicSessionPage';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatStay } from '@/lib/dates';
import { readScopedPublicContext } from '@/lib/public-context';
import {
  useInvitationGeneration,
  usePublicSession,
} from '@/lib/use-public-session';
import { GuestForm } from './GuestForm';
import { guestInvitations } from './guest-session';
import { guestText as text } from './text';

/** Minimum gap between background identity checks while the form is shown. */
export const GUEST_RECHECK_INTERVAL_MS = 30_000;

/**
 * Reads the registration the guest cookie authorizes. Another tab can replace
 * the cookie, so a different slot is treated as unavailable and never shown.
 */
function readGuestContext(guestId: string, signal?: AbortSignal) {
  return readScopedPublicContext<PublicGuestRegistration, 'guestId'>(
    '/public/guest-registration',
    'guestId',
    guestId,
    signal,
  );
}

const routeForSession = (session: GuestSessionBody) =>
  `/guest/${encodeURIComponent(session.guestId)}`;

export function GuestPage() {
  const { guestId } = useParams();
  const generation = useInvitationGeneration(guestInvitations);
  // Force drafts and transient errors to be discarded on an identity change,
  // and start over on the bare route when a new link arrives.
  return (
    <GuestSession
      key={guestId ?? `invitation-${generation}`}
      guestId={guestId}
    />
  );
}

function GuestSession({ guestId }: { guestId?: string }) {
  const [context, setContext] = useState<PublicGuestRegistration | null>(null);
  const [loadError, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const session = usePublicSession({
    invitations: guestInvitations,
    hasIdentity: Boolean(guestId),
    routeFor: routeForSession,
    sessionPath: '/public/sessions/guest',
    // Discard personal data even if clearing the cookie fails.
    onEnd: () => setContext(null),
  });
  const { ended, exchange } = session;
  const error = guestId ? loadError : exchange.error;
  const accessUnavailable = isPublicAccessLost(error);

  /**
   * If `cause` is lost access, drops the guest's personal data and shows the
   * uniform notice instead of the form. Returns whether it was.
   */
  function loseAccess(cause: unknown) {
    if (!isPublicAccessLost(cause)) return false;
    setContext(null);
    setError(cause);
    return true;
  }
  useEffect(() => {
    if (!guestId || ended) return;
    const id = guestId;
    let active = true;
    const controller = new AbortController();
    async function load() {
      try {
        const value = await readGuestContext(id, controller.signal);
        if (!active) return;
        setContext(value);
        setConfirmed(value.status === 'submitted');
        setError(null);
      } catch (cause) {
        if (active) {
          setContext(null);
          setError(cause);
        }
      }
    }
    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [guestId, attempt, ended]);

  // A different tab can replace the cookie. Verify identity on return, without
  // writing refreshed details over a draft or exposing the other slot's data.
  // Saves carry the identity too, so these checks only keep the display
  // honest, and are spaced out to stay within the shared public rate limit.
  const hasContext = context !== null;
  useEffect(() => {
    if (!guestId || ended || accessUnavailable) return;
    let inFlight: AbortController | null = null;
    // The read that produced the context counts as the latest check. Without
    // a context the user is waiting on a failed load, so retry on every return.
    let lastCheck = hasContext ? Date.now() : -Infinity;
    const run = () => {
      // Returning to a tab fires both focus and visibilitychange.
      if (inFlight) return;
      if (Date.now() - lastCheck < GUEST_RECHECK_INTERVAL_MS) return;
      lastCheck = hasContext ? Date.now() : -Infinity;
      const request = new AbortController();
      inFlight = request;
      readGuestContext(guestId, request.signal)
        .then((value) => {
          if (request.signal.aborted) return;
          if (!hasContext) {
            setContext(value);
            setConfirmed(value.status === 'submitted');
          }
          setError((previous: unknown) =>
            isPublicAccessLost(previous) ? previous : null,
          );
        })
        .catch((cause: unknown) => {
          if (request.signal.aborted) return;
          if (!loseAccess(cause) && !hasContext) setError(cause);
          // With the form shown, a transient failure (network, 5xx, 429) is
          // not worth a banner; the next check or the save surfaces it.
        })
        .finally(() => {
          if (inFlight === request) inFlight = null;
        });
    };
    const check = () => {
      if (document.visibilityState !== 'hidden') run();
    };
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      inFlight?.abort();
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [guestId, ended, hasContext, accessUnavailable]);

  /** Re-reads the context; lost access replaces the page with the notice. */
  async function refreshContext(id: string) {
    try {
      return await readGuestContext(id);
    } catch (cause) {
      loseAccess(cause);
      throw cause;
    }
  }

  async function save(body: GuestInput, expectedUpdatedAt: IsoDateTime | null) {
    if (!guestId) throw new ApiError('notFound', 404);
    const request: GuestSaveBody & { guestId: string } = {
      ...body,
      guestId,
      // A draft based on an older save gets a 409 instead of overwriting it.
      expectedUpdatedAt,
    };
    try {
      const saved = await apiRequest<GuestRegistration>(
        '/public/guest-registration',
        { method: 'PUT', body: request },
      );
      setContext((value) =>
        value
          ? {
              ...value,
              // No guest link returns guest-written details, so correcting
              // starts from the draft kept in this tab's memory only. A
              // reload starts from an empty form.
              details: body,
              detailsHidden: false,
              status: saved.status,
              updatedAt: saved.updatedAt,
            }
          : null,
      );
      setConfirmed(true);
      return saved.updatedAt ?? null;
    } catch (cause) {
      // The server answers a concurrent change with 409, so a 404 or 401 here
      // means access ended: show the notice instead of the form.
      loseAccess(cause);
      throw cause;
    }
  }

  return (
    <PublicSessionPage
      text={text}
      session={session}
      unavailable={accessUnavailable}
      confirmed={confirmed}
    >
      {(Boolean(error) || !context) && (
        <PublicAccessStatus
          text={text}
          error={error}
          onRetry={() => {
            if (!guestId) {
              exchange.retry();
              return;
            }
            setError(null);
            setAttempt((value) => value + 1);
          }}
        />
      )}
      {context && (
        <>
          <section aria-label={text.stay}>
            <h2 className="font-semibold">{context.accommodationName}</h2>
            <p>{formatStay(context.bookingCheckIn, context.bookingCheckOut)}</p>
          </section>
          {confirmed ? (
            <>
              <Alert variant="success" title={text.saved} />
              <Button onClick={() => setConfirmed(false)}>
                {text.correct}
              </Button>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-3">
                {text.explanation.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
              {context.detailsHidden && <Alert title={text.detailsHidden} />}
              <GuestForm
                details={context.details}
                version={context.updatedAt ?? null}
                onSave={save}
                onReload={async () => {
                  if (!guestId) return;
                  const value = await refreshContext(guestId);
                  setContext(value);
                  return value.updatedAt ?? null;
                }}
              />
            </>
          )}
        </>
      )}
    </PublicSessionPage>
  );
}
