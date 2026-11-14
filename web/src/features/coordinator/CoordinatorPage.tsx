import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { apiRequest } from '@/api/client';
import { ApiError, describeError, isApiError } from '@/api/errors';
import { queryKeys } from '@/api/query-keys';
import type { CoordinatorBooking, CoordinatorGuestSlot } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmAction } from '@/components/ui/confirm-action';
import { ErrorState, LoadingState } from '@/components/ui/states';
import { GuestStatusBadge } from '@/features/bookings/GuestRegistrationsSection';
import { TokenLinkPanel } from '@/features/bookings/TokenLinkPanel';
import { formatStay } from '@/lib/dates';
import { useDocumentTitle } from '@/lib/use-document-title';
import { useNoReferrer } from '@/lib/use-no-referrer';
import { strings } from '@/locales';
import {
  accessLost,
  useCoordinatorBooking,
  useGenerateGuestLink,
  useRevokeGuestLink,
} from './api';
import {
  clearCoordinatorInvitation,
  currentCoordinatorInvitation,
  exchangeCoordinatorInvitation,
} from './coordinator-session';

const text = strings.coordinator;

export function CoordinatorPage() {
  const { bookingId } = useParams();
  // Discard transient state and one-time links on an identity change.
  return (
    <CoordinatorSession key={bookingId ?? 'invitation'} bookingId={bookingId} />
  );
}

/**
 * `/coordinator` exchanges the link's token and moves on to
 * `/coordinator/:bookingId`, which reads the booking through the cookie. The
 * bare route never restores an existing cookie on its own.
 */
function CoordinatorSession({ bookingId }: { bookingId?: string }) {
  useDocumentTitle(text.title);
  useNoReferrer();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [invitation] = useState(currentCoordinatorInvitation);
  const [exchangeError, setExchangeError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [ended, setEnded] = useState(false);
  const [ending, setEnding] = useState(false);
  const [endError, setEndError] = useState<unknown>(null);

  const booking = useCoordinatorBooking(bookingId ?? '', !!bookingId && !ended);
  const error = bookingId ? booking.error : exchangeError;
  const unavailable = accessLost(error);
  // Lost access hides what was loaded before.
  const data = unavailable ? undefined : booking.data;

  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [ended, unavailable]);

  useEffect(() => {
    if (bookingId || ended) return;
    let active = true;
    async function exchange() {
      try {
        if (!invitation) throw new ApiError('notFound', 404);
        const session = await exchangeCoordinatorInvitation(invitation);
        // Clear even if this effect was torn down meanwhile, so a later
        // visit to /coordinator cannot reuse the resolved exchange.
        clearCoordinatorInvitation();
        if (!active) return;
        await navigate(
          `/coordinator/${encodeURIComponent(session.bookingId)}`,
          { replace: true },
        );
      } catch (cause) {
        if (active) setExchangeError(cause);
      }
    }
    void exchange();
    return () => {
      active = false;
    };
  }, [bookingId, invitation, navigate, attempt, ended]);

  async function endSession() {
    setEnding(true);
    setEndError(null);
    setEnded(true);
    clearCoordinatorInvitation();
    await queryClient.cancelQueries({ queryKey: queryKeys.coordinator.all });
    queryClient.removeQueries({ queryKey: queryKeys.coordinator.all });
    try {
      // An exchange already in flight may still set a cookie. Clear it last.
      await invitation?.exchange?.catch(() => undefined);
      await apiRequest('/public/sessions/coordinator', { method: 'DELETE' });
    } catch (cause) {
      setEndError(cause);
    } finally {
      setEnding(false);
    }
  }

  function retry() {
    if (bookingId) {
      void booking.refetch();
    } else {
      setExchangeError(null);
      setAttempt((value) => value + 1);
    }
  }

  return (
    <main
      id="main-content"
      className="mx-auto flex min-h-screen max-w-2xl flex-col gap-6 px-4 py-8"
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
          {unavailable ? (
            <Alert
              variant="error"
              title={text.unavailable}
              details={[text.unavailableDetail]}
            />
          ) : data ? (
            <BookingOverview
              bookingId={data.bookingId}
              booking={data}
              refreshing={booking.isFetching}
              refreshError={booking.isRefetchError ? booking.error : null}
              onRefresh={() => void booking.refetch()}
            />
          ) : error ? (
            <ErrorState error={error} onRetry={retry} />
          ) : (
            <LoadingState />
          )}
          <Button
            variant="secondary"
            pending={ending}
            className="self-start"
            onClick={() => void endSession()}
          >
            {text.end}
          </Button>
        </>
      )}
    </main>
  );
}

function BookingOverview({
  bookingId,
  booking,
  refreshing,
  refreshError,
  onRefresh,
}: {
  bookingId: string;
  booking: CoordinatorBooking;
  refreshing: boolean;
  refreshError: unknown;
  onRefresh: () => void;
}) {
  return (
    <>
      <section
        aria-labelledby="coordinator-stay-title"
        className="flex flex-col gap-2 rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
      >
        <h2 id="coordinator-stay-title" className="text-lg font-semibold">
          {booking.accommodationName}
        </h2>
        <p>{formatStay(booking.checkIn, booking.checkOut)}</p>
        <p className="font-medium">
          {text.progress(booking.submittedGuestCount, booking.guestCount)}
        </p>
        <p className="text-sm text-stone-600">{text.description}</p>
        <p className="text-sm text-stone-600">{text.deadline}</p>
      </section>

      <section
        aria-labelledby="coordinator-guests-title"
        className="rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="coordinator-guests-title" className="text-lg font-semibold">
            {text.guestsTitle}
          </h2>
          <Button
            variant="secondary"
            size="sm"
            pending={refreshing}
            onClick={onRefresh}
          >
            {refreshing ? text.refreshing : text.refresh}
          </Button>
        </div>

        {refreshError !== null && (
          <Alert
            className="mt-3"
            title={text.refreshFailed}
            details={[describeError(refreshError).summary]}
          />
        )}

        {booking.guestRegistrations.length === 0 ? (
          <p className="mt-3 text-sm text-stone-600">{text.empty}</p>
        ) : (
          <ul className="mt-4 flex flex-col gap-3">
            {booking.guestRegistrations.map((slot, index) => (
              <GuestSlotRow
                key={slot.id}
                bookingId={bookingId}
                slot={slot}
                number={index + 1}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function GuestSlotRow({
  bookingId,
  slot,
  number,
}: {
  bookingId: string;
  slot: CoordinatorGuestSlot;
  number: number;
}) {
  const generate = useGenerateGuestLink(bookingId);
  const revoke = useRevokeGuestLink(bookingId);

  // One-time token: component state only.
  const [token, setToken] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);

  // Generate and revoke race if they overlap, so only one may run at a time.
  const busy = generate.isPending || revoke.isPending;

  // Lost access replaces the whole page (see useRefreshAfterWrite), so a 404
  // that reaches this row is about the slot itself.
  const generateFailure = generate.isError
    ? isApiError(generate.error, 'notFound')
      ? { summary: text.issueFailed, details: [] as readonly string[] }
      : describeError(generate.error)
    : null;
  const revokeFailure = revoke.isError
    ? isApiError(revoke.error, 'notFound')
      ? { summary: text.nothingToRevoke, details: [] as readonly string[] }
      : describeError(revoke.error)
    : null;

  // No automatic retry: after an ambiguous failure the server may already
  // have replaced the link, so issuing another is the user's call.
  const issue = () => {
    setRevoked(false);
    revoke.reset();
    generate.mutate(slot.id, {
      onSuccess: (response) => {
        setToken(response.guestToken);
        generate.reset();
      },
    });
  };

  return (
    <li className="rounded-md border border-stone-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium">{text.slot(number)}</h3>
          <p className="text-sm text-stone-600">
            {slot.hasActiveLink ? text.linkActive : text.noLink}
          </p>
        </div>
        <GuestStatusBadge status={slot.status} />
      </div>

      <div className="mt-3 flex flex-col gap-3">
        {generateFailure && (
          <Alert
            variant="error"
            title={generateFailure.summary}
            details={generateFailure.details}
          />
        )}
        {revokeFailure && (
          <Alert
            variant="error"
            title={revokeFailure.summary}
            details={revokeFailure.details}
          />
        )}
        {revoked && <Alert variant="success" title={text.revoked} />}

        {token && (
          <TokenLinkPanel
            key={token}
            kind="guest"
            token={token}
            focusOnMount
            onDismiss={() => setToken(null)}
          />
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
          {slot.hasActiveLink ? (
            <ConfirmAction
              label={text.replace}
              pendingLabel={text.generating}
              message={text.replaceConfirm}
              confirmLabel={text.replaceConfirmAction}
              pending={generate.isPending}
              disabled={busy}
              variant="primary"
              onConfirm={issue}
            />
          ) : (
            <Button
              size="sm"
              pending={generate.isPending}
              disabled={busy}
              onClick={issue}
            >
              {generate.isPending ? text.generating : text.generate}
            </Button>
          )}
          {slot.hasActiveLink && (
            <ConfirmAction
              label={text.revoke}
              pendingLabel={text.revoking}
              message={text.revokeConfirm}
              confirmLabel={text.revokeConfirmAction}
              pending={revoke.isPending}
              disabled={busy}
              variant="danger"
              onConfirm={() => {
                setRevoked(false);
                generate.reset();
                revoke.mutate(slot.id, {
                  onSuccess: () => {
                    setToken(null);
                    setRevoked(true);
                  },
                });
              }}
            />
          )}
        </div>
      </div>
    </li>
  );
}
