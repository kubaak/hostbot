import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { describeError, isPublicAccessLost } from '@/api/errors';
import { queryKeys } from '@/api/query-keys';
import type {
  CoordinatorBooking,
  CoordinatorSession as CoordinatorSessionBody,
} from '@/api/types';
import {
  PublicAccessStatus,
  PublicSessionPage,
} from '@/components/PublicSessionPage';
import { MotionProvider } from '@/components/MotionProvider';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { formatStay } from '@/lib/dates';
import {
  useInvitationGeneration,
  usePublicSession,
} from '@/lib/use-public-session';
import { strings } from '@/locales';
import { useCoordinatorBooking } from './api';
import { coordinatorInvitations } from './coordinator-session';
import { GuestLinkPanel, GuestList } from './CoordinatorSections';
import { CoordinatorWizard } from './CoordinatorWizard';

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
        <BookingView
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

type BookingViewProps = {
  booking: CoordinatorBooking;
  refreshing: boolean;
  refreshError: unknown;
  onRefresh: () => void;
};

/**
 * A coordinator whose own registration is still pending is walked through
 * the wizard; everyone else lands on the overview. Decided once, when the
 * booking first loads: saving the lead guest mid-wizard mustn't skip the
 * steps after it. Nothing is stored, so a reload starts from the booking.
 */
function BookingView(props: BookingViewProps) {
  const [inWizard, setInWizard] = useState(
    () => props.booking.leadGuest.status === 'pending',
  );
  return (
    <MotionProvider>
      {inWizard ? (
        <CoordinatorWizard
          booking={props.booking}
          onFinish={() => setInWizard(false)}
        />
      ) : (
        <BookingOverview {...props} />
      )}
    </MotionProvider>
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
