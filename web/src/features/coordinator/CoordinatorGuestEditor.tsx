import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { apiRequest } from '@/api/client';
import {
  describeError,
  isConcurrentChange,
  isPublicAccessLost,
} from '@/api/errors';
import { queryKeys } from '@/api/query-keys';
import type {
  CoordinatorBooking,
  CoordinatorGuestSaveBody,
  CoordinatorGuestSlot,
  GuestInput,
  GuestRegistration,
  IsoDateTime,
} from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { LoadingState } from '@/components/ui/states';
import { GuestForm } from '@/features/guest-registration/GuestForm';
import { strings } from '@/locales';
import { readCoordinatorBooking } from './api';
import { editorModeFor, type EditorMode } from './editor-mode';

const text = strings.coordinator;

const registrationPath = (guestId: string) =>
  `/public/coordinator/guests/${encodeURIComponent(guestId)}/registration`;

/**
 * The coordinator's form for one guest registration. Details live in
 * component state only, never in the query cache. When the slot changes
 * under it so that this editor no longer applies (the guest filled it in
 * meanwhile), `onClose` is called with a notice for the row.
 *
 * A save in `fill` or `replace` mode makes the details the coordinator's,
 * so the editor then switches to `edit` with the saved registration: a later
 * conflict reloads the latest details instead of closing as unavailable.
 */
export function CoordinatorGuestEditor({
  bookingId,
  slot,
  mode: initialMode,
  onClose,
}: {
  bookingId: string;
  slot: CoordinatorGuestSlot;
  mode: EditorMode;
  onClose: (notice?: string) => void;
}) {
  const queryClient = useQueryClient();
  const bookingKey = queryKeys.coordinator.booking(bookingId);
  const path = registrationPath(slot.id);
  const [mode, setMode] = useState(initialMode);

  // The version the empty form starts from, fixed when it opens, so a
  // guest's save after that makes this save a 409 rather than being
  // overwritten unseen.
  const [openedVersion] = useState<IsoDateTime | null>(
    initialMode === 'replace' ? (slot.updatedAt ?? null) : null,
  );
  const [registration, setRegistration] = useState<GuestRegistration | null>(
    null,
  );
  const [loadError, setLoadError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  /** Re-reads the booking: lost access replaces the page with the notice. */
  const refreshBooking = () =>
    queryClient.query<CoordinatorBooking>({
      queryKey: bookingKey,
      queryFn: ({ signal }) => readCoordinatorBooking(bookingId, signal),
      staleTime: 0,
    });

  // Only an editor opened in edit mode loads the details; one that switched
  // to edit after a save already holds the saved registration.
  useEffect(() => {
    if (initialMode !== 'edit') return;
    const controller = new AbortController();
    apiRequest<GuestRegistration>(path, { signal: controller.signal })
      .then((value) => {
        setRegistration(value);
        setLoadError(null);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(cause);
        // The guest may have filled it in since, or access ended.
        if (isPublicAccessLost(cause)) void refreshBooking().catch(() => {});
      });
    return () => controller.abort();
    // refreshBooking only reads stable values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMode, path, attempt]);

  async function save(body: GuestInput, expectedUpdatedAt: IsoDateTime | null) {
    const request: CoordinatorGuestSaveBody = {
      ...body,
      expectedUpdatedAt,
      ...(mode === 'replace' ? { replaceGuestDetails: true } : {}),
    };
    try {
      const saved = await apiRequest<GuestRegistration>(path, {
        method: 'PUT',
        body: request,
      });
      // Not awaited: the row's status and author follow.
      void queryClient.invalidateQueries({ queryKey: bookingKey });
      setRegistration(saved);
      setMode('edit');
      return saved.updatedAt ?? null;
    } catch (cause) {
      if (isPublicAccessLost(cause) || isConcurrentChange(cause)) {
        void queryClient.invalidateQueries({ queryKey: bookingKey });
      }
      throw cause;
    }
  }

  /** After a conflict: the latest version to base the next save on. */
  async function reload(): Promise<IsoDateTime | null | void> {
    if (mode === 'edit') {
      try {
        const value = await apiRequest<GuestRegistration>(path);
        setRegistration(value);
        return value.updatedAt ?? null;
      } catch (cause) {
        if (isPublicAccessLost(cause)) {
          await refreshBooking();
          onClose(text.detailsUnavailable);
          return;
        }
        throw cause;
      }
    }

    const booking = await refreshBooking();
    const latest = booking.guestRegistrations.find(({ id }) => id === slot.id);
    if (!latest || editorModeFor(latest) !== mode) {
      onClose(text.detailsUnavailable);
      return;
    }
    // Replacing still discards whatever the guest entered, unseen.
    return latest.updatedAt ?? null;
  }

  return (
    <div className="flex flex-col gap-3 rounded-md border border-stone-200 bg-stone-50 p-4">
      {mode === 'replace' && <Alert title={text.replacing} />}
      {mode === 'edit' && !registration ? (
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
          details={mode === 'edit' ? registration?.details : undefined}
          version={
            mode === 'edit' ? (registration?.updatedAt ?? null) : openedVersion
          }
          onSave={save}
          onReload={reload}
        />
      )}
      <div>
        <Button size="sm" variant="secondary" onClick={() => onClose()}>
          {text.closeForm}
        </Button>
      </div>
    </div>
  );
}
