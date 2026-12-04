import { useState } from 'react';
import type { BookingDetail } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { ConfirmAction } from '@/components/ui/confirm-action';
import { strings } from '@/locales';
import {
  useRegenerateCoordinatorToken,
  useRevokeCoordinatorAccess,
} from './api';
import { describeAccessError } from '@/api/access-errors';
import { IssueLinkError } from './LinkUnavailableAlert';
import { TokenLinkPanel } from '@/components/TokenLinkPanel';

export function CoordinatorAccessSection({
  bookingId,
  booking,
}: {
  bookingId: string;
  booking: BookingDetail;
}) {
  const text = strings.bookings.coordinator;
  const regenerate = useRegenerateCoordinatorToken(bookingId);
  const revoke = useRevokeCoordinatorAccess(bookingId);

  // One-time token: component state only.
  const [token, setToken] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);

  // Generate and revoke race if they overlap, so only one may run at a time.
  const busy = regenerate.isPending || revoke.isPending;

  const revokeFailure = revoke.isError
    ? describeAccessError(revoke.error)
    : null;

  return (
    <section
      aria-labelledby="coordinator-access-title"
      className="rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      <h2 id="coordinator-access-title" className="text-lg font-semibold">
        {text.title}
      </h2>
      <p className="mt-1 text-sm text-stone-600">{text.description}</p>

      <div className="mt-4 flex flex-col gap-4">
        {booking.status !== 'open' && (
          <Alert variant="info" title={text.closed} />
        )}

        {regenerate.isError && <IssueLinkError error={regenerate.error} />}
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
            kind="coordinator"
            token={token}
            focusOnMount
            onDismiss={() => setToken(null)}
          />
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start">
          {booking.status === 'open' && (
            <ConfirmAction
              label={text.generate}
              pendingLabel={text.generating}
              message={text.generateConfirm}
              confirmLabel={text.generateConfirmAction}
              pending={regenerate.isPending}
              disabled={busy}
              variant="primary"
              onConfirm={() => {
                setRevoked(false);
                regenerate.mutate(undefined, {
                  onSuccess: (response) => {
                    setToken(response.coordinatorToken);
                    regenerate.reset();
                  },
                });
              }}
            />
          )}
          <ConfirmAction
            label={text.revoke}
            pendingLabel={text.revoking}
            message={text.revokeConfirm}
            confirmLabel={text.revokeConfirmAction}
            pending={revoke.isPending}
            disabled={busy}
            variant="danger"
            onConfirm={() =>
              revoke.mutate(undefined, {
                onSuccess: () => {
                  setToken(null);
                  setRevoked(true);
                },
              })
            }
          />
        </div>
      </div>
    </section>
  );
}
