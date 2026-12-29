import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { describeAccessError } from '@/api/access-errors';
import { describeError, isApiError, isPublicAccessLost } from '@/api/errors';
import { queryKeys } from '@/api/query-keys';
import type {
  CoordinatorBooking,
  CoordinatorGuestRegistration,
  CoordinatorSession as CoordinatorSessionBody,
} from '@/api/types';
import {
  PublicAccessStatus,
  PublicSessionPage,
} from '@/components/PublicSessionPage';
import { GuestStatusBadge } from '@/components/GuestStatusBadge';
import { TokenLinkPanel } from '@/components/TokenLinkPanel';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ConfirmAction } from '@/components/ui/confirm-action';
import { formatStay } from '@/lib/dates';
import {
  useInvitationGeneration,
  usePublicSession,
} from '@/lib/use-public-session';
import { strings } from '@/locales';
import {
  CoordinatorRecheckError,
  useCoordinatorBooking,
  useGenerateGuestLink,
  useReleaseGuestRegistration,
  useRevokeGuestLink,
} from './api';
import { coordinatorInvitations } from './coordinator-session';
import { CoordinatorGuestEditor } from './CoordinatorGuestEditor';
import { CoordinatorLeadGuestEditor } from './CoordinatorLeadGuestEditor';
import { editorModeFor, type EditorMode } from './editor-mode';

const text = strings.coordinator;

export function CoordinatorPage() {
  const { bookingId } = useParams();
  const generation = useInvitationGeneration(coordinatorInvitations);
  // Discard transient state and one-time links on an identity change, and
  // start over on the bare route when a new link arrives.
  return (
    <CoordinatorSession
      key={bookingId ?? `invitation-${generation}`}
      bookingId={bookingId}
    />
  );
}

const routeForSession = (session: CoordinatorSessionBody) =>
  `/coordinator/${encodeURIComponent(session.bookingId)}`;

/**
 * `/coordinator` exchanges the link's token and moves on to
 * `/coordinator/:bookingId`, which reads the booking through the cookie. The
 * bare route never restores an existing cookie on its own.
 */
function CoordinatorSession({ bookingId }: { bookingId?: string }) {
  const queryClient = useQueryClient();
  const session = usePublicSession({
    invitations: coordinatorInvitations,
    hasIdentity: Boolean(bookingId),
    routeFor: routeForSession,
    sessionPath: '/public/sessions/coordinator',
    onEnd: async () => {
      await queryClient.cancelQueries({ queryKey: queryKeys.coordinator.all });
      queryClient.removeQueries({ queryKey: queryKeys.coordinator.all });
    },
  });
  const booking = useCoordinatorBooking(session.ended ? undefined : bookingId);
  const error = bookingId ? booking?.error : session.exchange.error;
  // Decided once for the page: lost access hides what was loaded before.
  const unavailable = isPublicAccessLost(error);

  return (
    <PublicSessionPage
      text={text}
      session={session}
      unavailable={unavailable}
      wide
    >
      {booking?.data && !unavailable ? (
        <BookingOverview
          booking={booking.data}
          refreshing={booking.isFetching}
          refreshError={booking.isRefetchError ? booking.error : null}
          onRefresh={() => void booking.refetch()}
        />
      ) : (
        <PublicAccessStatus
          text={text}
          error={error}
          onRetry={
            booking ? () => void booking.refetch() : session.exchange.retry
          }
        />
      )}
    </PublicSessionPage>
  );
}

function BookingOverview({
  booking,
  refreshing,
  refreshError,
  onRefresh,
}: {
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

      <GuestLinkPanel booking={booking} />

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

        <GuestList booking={booking} />
      </section>
    </>
  );
}

/**
 * The lead guest, the extra guests registered so far, and how many the guest
 * count still leaves room for, which the coordinator can add (ADR 0004).
 */
function GuestList({ booking }: { booking: CoordinatorBooking }) {
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // The lead guest takes one place.
  const missing = booking.guestCount - 1 - booking.guestRegistrations.length;

  return (
    <>
      {notice && <Alert className="mt-3" title={notice} />}

      <ul className="mt-4 flex flex-col gap-3">
        <LeadGuestRow booking={booking} />
        {/* The lead guest is guest 1, so the extra guests start at 2. */}
        {booking.guestRegistrations.map((registration, index) => (
          <GuestRow
            key={registration.id}
            bookingId={booking.bookingId}
            registration={registration}
            number={index + 2}
            onReleased={() => setNotice(text.released)}
          />
        ))}
      </ul>

      <div className="mt-4 flex flex-col gap-3">
        <p className="text-sm text-stone-700">
          {missing > 0 ? text.missing(missing) : text.allRegistered}
        </p>
        {adding ? (
          <div className="flex flex-col gap-2">
            <h3 className="font-medium">{text.addGuestTitle}</h3>
            <CoordinatorGuestEditor
              bookingId={booking.bookingId}
              mode="add"
              onClose={(closeNotice) => {
                setAdding(false);
                setNotice(closeNotice ?? null);
              }}
            />
          </div>
        ) : (
          missing > 0 && (
            <div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setNotice(null);
                  setAdding(true);
                }}
              >
                {text.addGuest}
              </Button>
            </div>
          )
        )}
      </div>
    </>
  );
}

function describeSlotFailure(error: unknown, notFound: string) {
  if (!error || error instanceof CoordinatorRecheckError) return null;
  return isApiError(error, 'notFound')
    ? { summary: notFound, details: [] }
    : describeAccessError(error);
}

/** The booking's one guest link, shared by all its guests. */
function GuestLinkPanel({ booking }: { booking: CoordinatorBooking }) {
  const linkText = text.guestLink;
  const generate = useGenerateGuestLink(booking.bookingId);
  const revoke = useRevokeGuestLink(booking.bookingId);

  // One-time token: component state only.
  const [token, setToken] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);

  // Generate and revoke race if they overlap, so only one may run at a time.
  const busy = generate.isPending || revoke.isPending;

  // A 404 reaches this panel only after a successful re-read of the booking
  // (see useCoordinatorWrite): lost access replaces the whole page, and an
  // unconfirmed one fails with CoordinatorRecheckError instead.
  const generateFailure = describeSlotFailure(
    generate.error,
    linkText.issueFailed,
  );
  const revokeFailure = describeSlotFailure(
    revoke.error,
    linkText.nothingToRevoke,
  );

  // No automatic retry: after an ambiguous failure the server may already
  // have replaced the link, so issuing another is the user's call.
  const issue = () => {
    setRevoked(false);
    revoke.reset();
    generate.mutate(undefined, {
      onSuccess: (response) => {
        setToken(response.guestLinkToken);
        generate.reset();
      },
    });
  };

  return (
    <section
      aria-labelledby="coordinator-guest-link-title"
      className="flex flex-col gap-3 rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      <h2 id="coordinator-guest-link-title" className="text-lg font-semibold">
        {linkText.title}
      </h2>
      <p className="text-sm text-stone-600">{linkText.description}</p>
      <p className="text-sm font-medium">
        {booking.hasActiveGuestLink ? linkText.active : linkText.none}
      </p>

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
      {revoked && <Alert variant="success" title={linkText.revoked} />}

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
        {booking.hasActiveGuestLink ? (
          <ConfirmAction
            label={linkText.replace}
            pendingLabel={linkText.generating}
            message={linkText.replaceConfirm}
            confirmLabel={linkText.replaceConfirmAction}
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
            {generate.isPending ? linkText.generating : linkText.generate}
          </Button>
        )}
        {booking.hasActiveGuestLink && (
          <ConfirmAction
            label={linkText.revoke}
            pendingLabel={linkText.revoking}
            message={linkText.revokeConfirm}
            confirmLabel={linkText.revokeConfirmAction}
            pending={revoke.isPending}
            disabled={busy}
            variant="danger"
            onConfirm={() => {
              setRevoked(false);
              generate.reset();
              revoke.mutate(undefined, {
                onSuccess: () => {
                  setToken(null);
                  setRevoked(true);
                },
              });
            }}
          />
        )}
      </div>
    </section>
  );
}

/**
 * The coordinator's own registration as the lead guest (ADR 0003). Never
 * released: the coordinator corrects it instead.
 */
function LeadGuestRow({ booking }: { booking: CoordinatorBooking }) {
  const lead = booking.leadGuest;
  const [editing, setEditing] = useState(false);

  return (
    <li className="rounded-md border border-stone-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium">{text.leadSlot}</h3>
          <p className="text-sm text-stone-700">
            {`${lead.firstName} ${lead.lastName}`}
          </p>
          <p className="text-sm text-stone-600">{text.leadDescription}</p>
          {lead.status === 'submitted' && lead.author && (
            <p className="text-sm text-stone-600">{text.author[lead.author]}</p>
          )}
        </div>
        <GuestStatusBadge status={lead.status} />
      </div>

      <div className="mt-3">
        {editing ? (
          <CoordinatorLeadGuestEditor
            bookingId={booking.bookingId}
            onClose={() => setEditing(false)}
          />
        ) : (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setEditing(true)}
          >
            {lead.status === 'pending' ? text.fillIn : text.edit}
          </Button>
        )}
      </div>
    </li>
  );
}

function GuestRow({
  bookingId,
  registration,
  number,
  onReleased,
}: {
  bookingId: string;
  registration: CoordinatorGuestRegistration;
  number: number;
  /** The row goes away with the registration, so the list shows the notice. */
  onReleased: () => void;
}) {
  const release = useReleaseGuestRegistration(bookingId);
  // Guest details: component state inside the editor, never the cache.
  const [editor, setEditor] = useState<EditorMode | null>(null);
  const [editorNotice, setEditorNotice] = useState<string | null>(null);
  const mode = editorModeFor(registration);
  const openEditor = (next: EditorMode) => {
    setEditorNotice(null);
    setEditor(next);
  };

  const releaseFailure = describeSlotFailure(
    release.error,
    text.nothingToRelease,
  );

  return (
    <li className="rounded-md border border-stone-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-medium">{text.slot(number)}</h3>
          <p className="text-sm text-stone-700">
            {`${registration.givenNames} ${registration.surname}`}
          </p>
          <p className="text-sm text-stone-600">
            {text.author[registration.author]}
          </p>
        </div>
        <GuestStatusBadge status="submitted" />
      </div>

      <div className="mt-3 flex flex-col gap-3">
        {releaseFailure && (
          <Alert
            variant="error"
            title={releaseFailure.summary}
            details={releaseFailure.details}
          />
        )}
        {editorNotice && <Alert title={editorNotice} />}

        {editor ? (
          <CoordinatorGuestEditor
            bookingId={bookingId}
            registration={registration}
            mode={editor}
            onClose={(notice) => {
              setEditor(null);
              setEditorNotice(notice ?? null);
            }}
          />
        ) : (
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
            {mode === 'replace' ? (
              <ConfirmAction
                label={text.replaceDetails}
                pendingLabel={text.replaceDetails}
                message={text.replaceDetailsConfirm}
                confirmLabel={text.replaceDetailsConfirmAction}
                pending={false}
                disabled={release.isPending}
                variant="secondary"
                onConfirm={() => openEditor('replace')}
              />
            ) : (
              <Button
                size="sm"
                variant="secondary"
                disabled={release.isPending}
                onClick={() => openEditor(mode)}
              >
                {text.edit}
              </Button>
            )}
            <ConfirmAction
              label={text.release}
              pendingLabel={text.releasing}
              message={text.releaseConfirm}
              confirmLabel={text.releaseConfirmAction}
              pending={release.isPending}
              variant="danger"
              onConfirm={() => {
                setEditorNotice(null);
                // A promise rather than an onSuccess callback: the patch
                // removes this row, and callbacks of an unmounted observer
                // don't run. Failures show through release.error.
                release.mutateAsync(registration.id).then(onReleased, () => {});
              }}
            />
          </div>
        )}
      </div>
    </li>
  );
}
