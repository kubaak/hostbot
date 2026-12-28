import { useState } from 'react';
import { isApiError } from '@/api/errors';
import type { BookingDetail } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { ConfirmAction } from '@/components/ui/confirm-action';
import { TokenLinkPanel } from '@/components/TokenLinkPanel';
import { strings } from '@/locales';
import { describeAccessError } from '@/api/access-errors';
import { useGenerateGuestLink, useRevokeGuestLink } from './api';
import { IssueLinkError } from './LinkUnavailableAlert';

/** The booking's one guest link, shared by all its guests. */
export function GuestLinkSection({
  bookingId,
  booking,
}: {
  bookingId: string;
  booking: BookingDetail;
}) {
  const text = strings.bookings.guestLink;
  const generate = useGenerateGuestLink(bookingId);
  const revoke = useRevokeGuestLink(bookingId);

  // One-time token: component state only.
  const [token, setToken] = useState<string | null>(null);
  const [revoked, setRevoked] = useState(false);

  // Generate and revoke race if they overlap, so only one may run at a time.
  const busy = generate.isPending || revoke.isPending;

  const revokeFailure = revoke.isError
    ? isApiError(revoke.error, 'notFound')
      ? { summary: text.nothingToRevoke, details: [] as string[] }
      : describeAccessError(revoke.error)
    : null;

  return (
    <section
      aria-labelledby="guest-link-title"
      className="rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      <h2 id="guest-link-title" className="text-lg font-semibold">
        {text.title}
      </h2>
      <p className="mt-1 text-sm text-stone-600">{text.description}</p>
      <p className="mt-2 text-sm font-medium">
        {booking.hasActiveGuestLink ? text.active : text.none}
      </p>

      <div className="mt-4 flex flex-col gap-4">
        {generate.isError && <IssueLinkError error={generate.error} />}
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
          {booking.status === 'open' && (
            <ConfirmAction
              label={text.generate}
              pendingLabel={text.generating}
              message={text.generateConfirm}
              confirmLabel={text.generateConfirmAction}
              pending={generate.isPending}
              disabled={busy}
              variant="primary"
              onConfirm={() => {
                setRevoked(false);
                revoke.reset();
                generate.mutate(undefined, {
                  onSuccess: (response) => {
                    setToken(response.guestLinkToken);
                    generate.reset();
                  },
                });
              }}
            />
          )}
          {booking.hasActiveGuestLink && (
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
      </div>
    </section>
  );
}
