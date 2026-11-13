import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { apiRequest } from '@/api/client';
import { ApiError, isApiError } from '@/api/errors';
import type {
  GuestInput,
  GuestRegistration,
  GuestSaveBody,
  IsoDateTime,
  PublicGuestRegistration,
} from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { formatStay } from '@/lib/dates';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import { GuestForm } from './GuestForm';
import {
  clearGuestInvitation,
  currentGuestInvitation,
  exchangeGuestInvitation,
} from './guest-session';
import { guestText as text } from './text';

function unavailable(error: unknown) {
  return isApiError(error, 'unauthorized') || isApiError(error, 'notFound');
}

/** Minimum gap between background identity checks while the form is shown. */
export const GUEST_RECHECK_INTERVAL_MS = 30_000;

/**
 * Reads the registration the guest cookie authorizes. Another tab can replace
 * the cookie, so a different slot is treated as unavailable and never shown.
 */
async function readGuestContext(guestId: string, signal?: AbortSignal) {
  const value = await apiRequest<PublicGuestRegistration>(
    '/public/guest-registration',
    { signal },
  );
  if (value.guestId !== guestId) throw new ApiError('notFound', 404);
  return value;
}

export function GuestPage() {
  const { guestId } = useParams();
  // Force drafts and transient errors to be discarded on an identity change.
  return <GuestSession key={guestId ?? 'invitation'} guestId={guestId} />;
}

function GuestSession({ guestId }: { guestId?: string }) {
  useDocumentTitle(text.title);
  const navigate = useNavigate();
  const [invitation] = useState(currentGuestInvitation);
  const [context, setContext] = useState<PublicGuestRegistration | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [ended, setEnded] = useState(false);
  const [ending, setEnding] = useState(false);
  const [endError, setEndError] = useState<unknown>(null);
  const accessUnavailable = unavailable(error);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [confirmed, ended, accessUnavailable]);
  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'referrer';
    meta.content = 'no-referrer';
    document.head.append(meta);
    return () => meta.remove();
  }, []);
  useEffect(() => {
    if (ended) return;
    let active = true;
    const controller = new AbortController();
    async function load() {
      try {
        if (!guestId) {
          if (!invitation) throw new ApiError('notFound', 404);
          const session = await exchangeGuestInvitation(invitation);
          // Clear even if this effect was torn down meanwhile, so a later
          // visit to /guest cannot reuse the resolved exchange.
          clearGuestInvitation();
          if (!active) return;
          await navigate(`/guest/${encodeURIComponent(session.guestId)}`, {
            replace: true,
          });
          return;
        }
        const value = await readGuestContext(guestId, controller.signal);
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
  }, [guestId, invitation, navigate, attempt, ended]);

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
            unavailable(previous) ? previous : null,
          );
        })
        .catch((cause: unknown) => {
          if (request.signal.aborted) return;
          if (unavailable(cause)) {
            setContext(null);
            setError(cause);
          } else if (!hasContext) {
            setError(cause);
          }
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
      if (unavailable(cause)) {
        setContext(null);
        setError(cause);
      }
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
              details: saved.details ?? body,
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
      if (unavailable(cause)) {
        setContext(null);
        setError(cause);
      }
      throw cause;
    }
  }

  async function endSession() {
    setEnding(true);
    setEndError(null);
    // Discard personal data immediately, including if clearing the cookie fails.
    setContext(null);
    setEnded(true);
    clearGuestInvitation();
    try {
      // An exchange already in flight may still set a cookie. Clear it last.
      await invitation?.exchange?.catch(() => undefined);
      await apiRequest('/public/sessions/guest', { method: 'DELETE' });
    } catch (cause) {
      setEndError(cause);
    } finally {
      setEnding(false);
    }
  }

  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-screen max-w-xl flex-col gap-6 px-4 py-8"
    >
      <header>
        <p className="text-sm text-stone-600">{strings.appName}</p>
        <h1 ref={heading} tabIndex={-1} className="text-2xl font-semibold">
          {text.title}
        </h1>
      </header>
      {ended ? (
        <>
          <Alert title={text.ended} />
          {endError && (
            <ErrorState error={endError} onRetry={() => void endSession()} />
          )}
        </>
      ) : (
        <>
          {error &&
            (unavailable(error) ? (
              <Alert variant="error" title={text.unavailable} />
            ) : (
              <ErrorState
                error={error}
                onRetry={() => {
                  setError(null);
                  setAttempt((value) => value + 1);
                }}
              />
            ))}
          {!error && !context && <LoadingState />}
          {context && (
            <>
              <section aria-label={text.stay}>
                <h2 className="font-semibold">{context.accommodationName}</h2>
                <p>
                  {formatStay(context.bookingCheckIn, context.bookingCheckOut)}
                </p>
              </section>
              {confirmed ? (
                <>
                  <Alert variant="success" title={text.saved} />
                  <Button onClick={() => setConfirmed(false)}>
                    {text.correct}
                  </Button>
                </>
              ) : (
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
              )}
            </>
          )}
          <Button
            variant="secondary"
            pending={ending}
            onClick={() => void endSession()}
          >
            {text.end}
          </Button>
        </>
      )}
    </main>
  );
}
