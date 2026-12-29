import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { apiRequest } from '@/api/client';
import {
  describeError,
  isConcurrentChange,
  isPublicAccessLost,
} from '@/api/errors';
import { queryKeys } from '@/api/query-keys';
import type { GuestInput, IsoDateTime, LeadGuest } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingState } from '@/components/ui/states';
import { GuestForm } from '@/features/guest-registration/GuestForm';
import { strings } from '@/locales';

const text = strings.coordinator;

const LEAD_GUEST_PATH = '/public/coordinator/lead-guest';

/**
 * The coordinator's form for the lead guest, who is the coordinator
 * themselves (ADR 0003). Guests never write it, so it always loads in full:
 * there is no replace mode. Its details live in component state only, never
 * in the query cache.
 */
export function CoordinatorLeadGuestEditor({
  bookingId,
  onClose,
}: {
  bookingId: string;
  /** Left out where the surrounding page moves on instead (the wizard). */
  onClose?: () => void;
}) {
  const queryClient = useQueryClient();
  const bookingKey = queryKeys.coordinator.booking(bookingId);
  const [lead, setLead] = useState<LeadGuest | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  /** Re-reads the booking: lost access replaces the page with the notice. */
  const refreshBooking = () =>
    void queryClient.invalidateQueries({ queryKey: bookingKey });

  useEffect(() => {
    const controller = new AbortController();

    // The effect itself can't be async: it must return the cleanup.
    async function load() {
      try {
        const value = await apiRequest<LeadGuest>(LEAD_GUEST_PATH, {
          signal: controller.signal,
        });
        setLead(value);
        setLoadError(null);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setLoadError(cause);
        if (isPublicAccessLost(cause)) refreshBooking();
      }
    }

    void load();
    return () => controller.abort();
    // refreshBooking only reads stable values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  async function save(body: GuestInput, expectedUpdatedAt: IsoDateTime | null) {
    try {
      const saved = await apiRequest<LeadGuest>(LEAD_GUEST_PATH, {
        method: 'PUT',
        body: { ...body, expectedUpdatedAt },
      });
      // Not awaited: the row's name, status and author follow.
      refreshBooking();
      setLead(saved);
      return saved.updatedAt ?? null;
    } catch (cause) {
      if (isPublicAccessLost(cause) || isConcurrentChange(cause)) {
        refreshBooking();
      }
      throw cause;
    }
  }

  /** After a conflict: the latest version to base the next save on. */
  async function reload(): Promise<IsoDateTime | null> {
    try {
      const value = await apiRequest<LeadGuest>(LEAD_GUEST_PATH);
      setLead(value);
      return value.updatedAt ?? null;
    } catch (cause) {
      if (isPublicAccessLost(cause)) refreshBooking();
      throw cause;
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-stone-200 bg-stone-50 p-4">
      {!lead ? (
        loadError ? (
          <Alert
            variant="error"
            title={
              isPublicAccessLost(loadError)
                ? text.detailsUnavailable
                : describeError(loadError).summary
            }
          >
            {!isPublicAccessLost(loadError) && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setAttempt((value) => value + 1)}
              >
                {strings.common.retry}
              </Button>
            )}
          </Alert>
        ) : (
          <LoadingState label={text.loadingDetails} />
        )
      ) : (
        <GuestForm
          details={lead.details}
          name={{ surname: lead.lastName, givenNames: lead.firstName }}
          version={lead.updatedAt ?? null}
          onSave={save}
          onReload={reload}
        />
      )}
      {onClose && (
        <div>
          <Button size="sm" variant="secondary" onClick={onClose}>
            {text.closeForm}
          </Button>
        </div>
      )}
    </div>
  );
}
