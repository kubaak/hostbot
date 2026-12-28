import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { apiRequest } from '@/api/client';
import { isConflict, isPublicAccessLost } from '@/api/errors';
import type {
  GuestBookingContext,
  GuestInput,
  GuestSession as GuestSessionBody,
  GuestSubmission,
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
 * Reads what the guest link shows: the booking basics and whether a guest can
 * be added, never a registration. Another tab can open a different booking's
 * link, so a different booking is treated as unavailable and never shown.
 */
function readGuestContext(bookingId: string, signal?: AbortSignal) {
  return readScopedPublicContext<GuestBookingContext, 'bookingId'>(
    '/public/guest/booking',
    'bookingId',
    bookingId,
    signal,
  );
}

const routeForSession = (session: GuestSessionBody) =>
  `/guest/${encodeURIComponent(session.bookingId)}`;

export function GuestPage() {
  const { bookingId } = useParams();
  const generation = useInvitationGeneration(guestInvitations);
  // Force drafts and transient errors to be discarded on an identity change,
  // and start over on the bare route when a new link arrives.
  return (
    <GuestSession
      key={bookingId ?? `invitation-${generation}`}
      bookingId={bookingId}
    />
  );
}

/**
 * A guest's visit through the guest link. Each save submits one new
 * registration, which the guest can't read back or correct: to fix a
 * mistake, the coordinator or host releases it and the guest submits again
 * (ADR 0002). Nothing personal is kept in the page after a save.
 */
function GuestSession({ bookingId }: { bookingId?: string }) {
  const [context, setContext] = useState<GuestBookingContext | null>(null);
  const [loadError, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  // How many guests this page submitted; also gives each new form a fresh key.
  const [submissions, setSubmissions] = useState(0);
  const session = usePublicSession({
    invitations: guestInvitations,
    hasIdentity: Boolean(bookingId),
    routeFor: routeForSession,
    sessionPath: '/public/sessions/guest',
    onEnd: () => setContext(null),
  });
  const { ended, exchange } = session;
  const error = bookingId ? loadError : exchange.error;
  const accessUnavailable = isPublicAccessLost(error);

  /**
   * If `cause` is lost access, drops the page and shows the uniform notice
   * instead. Returns whether it was.
   */
  function loseAccess(cause: unknown) {
    if (!isPublicAccessLost(cause)) return false;
    setContext(null);
    setError(cause);
    return true;
  }

  useEffect(() => {
    if (!bookingId || ended) return;
    const id = bookingId;
    let active = true;
    const controller = new AbortController();
    async function load() {
      try {
        const value = await readGuestContext(id, controller.signal);
        if (!active) return;
        setContext(value);
        setFormOpen(value.newGuests === 'available');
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
  }, [bookingId, attempt, ended]);

  // A different tab can open another booking's link in this browser, and a
  // save goes to whichever booking the cookie holds. Verify identity on
  // return, so this page doesn't keep offering a form for a booking the
  // cookie no longer belongs to. Checks are spaced out to stay within the
  // shared public rate limit.
  const hasContext = context !== null;
  useEffect(() => {
    if (!bookingId || ended || accessUnavailable) return;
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
      readGuestContext(bookingId, request.signal)
        .then((value) => {
          if (request.signal.aborted) return;
          if (!hasContext) {
            setContext(value);
            setFormOpen(value.newGuests === 'available');
          }
          setError((previous: unknown) =>
            isPublicAccessLost(previous) ? previous : null,
          );
        })
        .catch((cause: unknown) => {
          if (request.signal.aborted) return;
          if (!loseAccess(cause) && !hasContext) setError(cause);
          // With the page shown, a transient failure (network, 5xx, 429) is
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
  }, [bookingId, ended, hasContext, accessUnavailable]);

  async function addGuest(body: GuestInput) {
    try {
      await apiRequest<GuestSubmission>('/public/guest/registrations', {
        method: 'POST',
        body,
      });
    } catch (cause) {
      // The server answers a full booking or a known document with a coded
      // 409, so a 404 or 401 here means access ended.
      if (!loseAccess(cause) && isConflict(cause, 'BOOKING_FULL')) {
        setContext((value) => value && { ...value, newGuests: 'full' });
      }
      throw cause;
    }
    setSubmissions((count) => count + 1);
    setFormOpen(false);
    // Whether another guest can still be added. Not awaited; a failure only
    // leaves the earlier answer in place, and lost access shows the notice.
    if (bookingId) {
      readGuestContext(bookingId)
        .then(setContext)
        .catch((cause: unknown) => loseAccess(cause));
    }
  }

  const submitted = submissions > 0;

  return (
    <PublicSessionPage
      text={text}
      session={session}
      unavailable={accessUnavailable}
      confirmed={submitted}
    >
      {(Boolean(error) || !context) && (
        <PublicAccessStatus
          text={text}
          error={error}
          onRetry={() => {
            if (!bookingId) {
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
            <p>{formatStay(context.checkIn, context.checkOut)}</p>
          </section>

          {submitted && !formOpen && (
            <Alert variant="success" title={text.submitted}>
              {text.submittedHint}
            </Alert>
          )}

          {!formOpen && context.newGuests === 'available' && (
            <Button className="self-start" onClick={() => setFormOpen(true)}>
              {text.addAnother}
            </Button>
          )}
          {!formOpen && context.newGuests === 'full' && (
            <Alert title={text.full} />
          )}

          {formOpen && (
            <section
              aria-labelledby="guest-form-title"
              className="flex flex-col gap-4"
            >
              <h2 id="guest-form-title" className="font-semibold">
                {text.newGuestTitle}
              </h2>
              <div className="flex flex-col gap-3">
                {text.explanation.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
                {!submitted && <p>{text.howItWorks}</p>}
              </div>
              <GuestForm key={submissions} onSave={(body) => addGuest(body)} />
              {submitted && (
                <Button
                  variant="secondary"
                  className="self-start"
                  onClick={() => setFormOpen(false)}
                >
                  {text.cancelEdit}
                </Button>
              )}
            </section>
          )}
        </>
      )}
    </PublicSessionPage>
  );
}
