import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { describeError, isApiError } from '@/api/errors';
import type { BookingDetail, UpdateBookingRequest } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { cn } from '@/lib/cn';
import { strings } from '@/locales';
import { useUpdateBooking } from './api';
import {
  buildUpdateRequest,
  createEditBookingSchema,
  defaultKeepIds,
  editDefaults,
  guestName,
  type EditBookingFormValues,
} from './booking-form';

interface EditBookingFormProps {
  /** The ID from the route, which is what the booking query is keyed by. */
  bookingId: string;
  booking: BookingDetail;
  /** Refetches the booking; resolves true when the latest version loaded. */
  onReload: () => Promise<boolean>;
}

export function EditBookingForm({
  bookingId,
  booking,
  onReload,
}: EditBookingFormProps) {
  const text = strings.bookings.edit;
  const updateBooking = useUpdateBooking(bookingId);
  const leadGuestHintId = useId();

  const schema = useMemo(() => createEditBookingSchema(booking), [booking]);
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<EditBookingFormValues>({
    resolver: zodResolver(schema),
    defaultValues: editDefaults(booking),
    // When the booking is reloaded, fields the host hasn't touched follow the
    // new data; fields they have edited keep their draft.
    values: editDefaults(booking),
    resetOptions: { keepDirtyValues: true },
  });

  const values = useWatch({ control });
  const guestCount = values.guestCount;

  const decreasing =
    typeof guestCount === 'number' &&
    Number.isInteger(guestCount) &&
    guestCount >= 1 &&
    guestCount < booking.guestCount;

  // The count includes the lead guest, who always stays: only extra guests
  // are chosen to keep.
  const keepCount = decreasing ? guestCount - 1 : 0;

  // The host's own choice of slots to keep, only valid for the count it was
  // made for. Otherwise the default applies: submitted slots first.
  const [selection, setSelection] = useState<{
    count: number;
    ids: string[];
  } | null>(null);

  const slotIds = new Set(booking.guestRegistrations.map(({ id }) => id));
  const keepIds =
    decreasing && selection?.count === guestCount
      ? selection.ids.filter((id) => slotIds.has(id))
      : decreasing
        ? defaultKeepIds(booking.guestRegistrations, keepCount)
        : [];
  const keepIsValid = !decreasing || keepIds.length === keepCount;

  const request = buildUpdateRequest(
    booking,
    {
      leadGuestFirstName:
        values.leadGuestFirstName ?? booking.leadGuest.firstName,
      leadGuestLastName: values.leadGuestLastName ?? booking.leadGuest.lastName,
      checkIn: values.checkIn ?? booking.checkIn,
      checkOut: values.checkOut ?? booking.checkOut,
      guestCount: guestCount ?? booking.guestCount,
      externalReference: values.externalReference ?? '',
    },
    keepIds,
  );
  const hasChanges = request !== null;

  // Shown live: the API can't clear a reference, so say so before submitting.
  const referenceCleared =
    Boolean(booking.externalReference) &&
    (values.externalReference ?? '').trim() === '';
  const referenceError =
    errors.externalReference?.message ??
    (referenceCleared ? text.referenceCannotClear : undefined);
  const requestKey = request ? JSON.stringify(request) : null;

  // Which exact request the host confirmed to remove slots; any edit after
  // that changes the key and asks again.
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null);
  const confirming = decreasing && confirmingKey === requestKey;

  const removed = decreasing
    ? booking.guestRegistrations
        // The lead guest is guest 1, so the extra guests start at 2.
        .map((registration, index) => ({ registration, number: index + 2 }))
        .filter(({ registration }) => !keepIds.includes(registration.id))
    : [];
  const removedSubmitted = removed.some(
    ({ registration }) => registration.status === 'submitted',
  );

  const onSubmit = handleSubmit((formValues) => {
    const next = buildUpdateRequest(booking, formValues, keepIds);

    if (!next || !keepIsValid || referenceCleared) return;

    if (decreasing) {
      // Removing slots deletes data, so it needs an explicit second step.
      setConfirmingKey(JSON.stringify(next));
      return;
    }

    send(next);
  });

  const send = (next: UpdateBookingRequest) => {
    updateBooking.mutate(next, {
      onSuccess: (updated) => {
        // Start clean: the form-wide keepDirtyValues must not apply here.
        reset(editDefaults(updated), { keepDirtyValues: false });
        setSelection(null);
        if (confirmingKey !== null) setFocusAfter('title');
        setConfirmingKey(null);
      },
    });
  };

  const confirmRemoval = () => {
    if (request && keepIsValid) send(request);
  };

  const error = updateBooking.isError ? updateBooking.error : null;
  const conflict = isApiError(error, 'conflict');
  const failure =
    error && !conflict
      ? isApiError(error, 'notFound')
        ? { summary: text.notEditableNow, details: [] as string[] }
        : describeError(error)
      : null;

  // Where focus goes once the removal confirm is gone.
  const saveRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [focusAfter, setFocusAfter] = useState<'save' | 'title' | null>(null);

  useEffect(() => {
    if (!focusAfter) return;
    (focusAfter === 'save' ? saveRef : titleRef).current?.focus();
    setFocusAfter(null);
  }, [focusAfter]);

  // Disabling the fields drops focus to the page; put it back once saving ends.
  const wasPending = useRef(false);
  const isPending = updateBooking.isPending;
  const failed = updateBooking.isError;

  useEffect(() => {
    if (isPending) {
      wasPending.current = true;
      return;
    }
    if (!wasPending.current) return;
    wasPending.current = false;

    const active = document.activeElement;
    if (!active || active === document.body) {
      setFocusAfter(failed ? 'save' : 'title');
    }
  }, [isPending, failed]);

  const cancelRemoval = () => {
    setConfirmingKey(null);
    setFocusAfter('save');
  };

  const [reloading, setReloading] = useState(false);
  const reload = async () => {
    setReloading(true);
    // The draft stays in the form; only the baseline it is compared with moves.
    const loaded = await onReload();
    setReloading(false);
    if (loaded) updateBooking.reset();
  };

  return (
    <section
      aria-labelledby="edit-booking-title"
      className="rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      <h2
        id="edit-booking-title"
        ref={titleRef}
        tabIndex={-1}
        className="text-lg font-semibold outline-none"
      >
        {text.title}
      </h2>

      <form noValidate onSubmit={onSubmit} className="mt-4">
        {/* Read-only while saving: the response resets every field, which
            would erase anything typed in the meantime. */}
        <fieldset
          disabled={updateBooking.isPending}
          className="flex min-w-0 flex-col gap-5"
        >
          {conflict && (
            <Alert variant="error" title={text.conflictTitle}>
              <p className="mt-1">{text.conflictDescription}</p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-3"
                pending={reloading}
                onClick={() => void reload()}
              >
                {reloading ? text.reloading : text.reload}
              </Button>
            </Alert>
          )}
          {failure && (
            <Alert
              variant="error"
              title={failure.summary}
              details={failure.details}
            />
          )}
          {updateBooking.isSuccess && !hasChanges && (
            <Alert variant="success" title={text.saved} />
          )}

          <fieldset
            aria-describedby={leadGuestHintId}
            className="flex min-w-0 flex-col gap-2"
          >
            <legend className="mb-1 text-sm font-medium">
              {strings.bookings.form.leadGuest}
            </legend>
            <div className="grid gap-5 sm:grid-cols-2">
              <TextField
                label={strings.bookings.form.leadGuestFirstName}
                autoComplete="off"
                error={errors.leadGuestFirstName?.message}
                {...register('leadGuestFirstName')}
              />
              <TextField
                label={strings.bookings.form.leadGuestLastName}
                autoComplete="off"
                error={errors.leadGuestLastName?.message}
                {...register('leadGuestLastName')}
              />
            </div>
            <p id={leadGuestHintId} className="text-sm text-stone-600">
              {strings.bookings.form.leadGuestHint}
            </p>
          </fieldset>

          <div className="grid gap-5 sm:grid-cols-2">
            <TextField
              label={strings.bookings.form.checkIn}
              type="date"
              error={errors.checkIn?.message}
              {...register('checkIn')}
            />
            <TextField
              label={strings.bookings.form.checkOut}
              type="date"
              error={errors.checkOut?.message}
              {...register('checkOut')}
            />
          </div>

          <TextField
            label={strings.bookings.form.externalReference}
            optional
            autoComplete="off"
            error={referenceError}
            {...register('externalReference')}
          />

          <TextField
            label={strings.bookings.form.guestCount}
            type="number"
            inputMode="numeric"
            min={1}
            max={50}
            hint={strings.bookings.form.guestCountHint}
            error={errors.guestCount?.message}
            {...register('guestCount', { valueAsNumber: true })}
          />

          {decreasing && (
            <fieldset className="flex flex-col gap-3 rounded-md border border-stone-300 p-4">
              <legend className="px-1 text-sm font-medium">
                {text.keep.legend(keepCount)}
              </legend>
              <p className="text-sm text-stone-600">{text.keep.description}</p>
              {/* Nothing to choose when only the lead guest stays: the
                  summary below lists every extra guest removed. */}
              {keepCount > 0 && (
                <ul className="flex flex-col gap-2">
                  {booking.guestRegistrations.map((registration, index) => {
                    const name = guestName(registration);
                    const checked = keepIds.includes(registration.id);

                    return (
                      <li key={registration.id}>
                        <label className="flex items-start gap-3 text-sm">
                          <input
                            type="checkbox"
                            className="mt-0.5 size-4 accent-primary"
                            checked={checked}
                            onChange={() =>
                              setSelection({
                                count: guestCount,
                                ids: checked
                                  ? keepIds.filter(
                                      (id) => id !== registration.id,
                                    )
                                  : [...keepIds, registration.id],
                              })
                            }
                          />
                          <span>
                            <span className="font-medium">
                              {text.keep.slot(index + 2)}
                            </span>{' '}
                            <span className="text-stone-600">
                              {
                                strings.bookings.guests.status[
                                  registration.status
                                ]
                              }
                              {' · '}
                              {name
                                ? text.keep.submitted(name)
                                : text.keep.pending}
                            </span>
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}

              {!keepIsValid && (
                <p role="alert" className="text-sm font-medium text-red-700">
                  {text.keep.mustSelect(keepCount, keepIds.length)}
                </p>
              )}

              {keepIsValid && removed.length > 0 && (
                <div className="text-sm">
                  <p className="font-medium">
                    {text.keep.removeSummary(removed.length)}
                  </p>
                  <ul className="mt-1 flex flex-col gap-1">
                    {removed.map(({ registration, number }) => (
                      <li
                        key={registration.id}
                        className={cn(
                          registration.status === 'submitted' &&
                            'rounded bg-red-50 px-2 py-1 font-medium text-red-900',
                        )}
                      >
                        {text.keep.slot(number)}
                        {registration.status === 'submitted'
                          ? `: ${guestName(registration) ?? ''} ${text.keep.removedSubmitted}`
                          : ` (${text.keep.removedPending})`}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </fieldset>
          )}

          {confirming && keepIsValid && (
            <RemovalConfirm
              message={text.confirmRemoval.message(removed.length)}
              warning={
                removedSubmitted ? text.confirmRemoval.submittedWarning : null
              }
              pending={updateBooking.isPending}
              onConfirm={confirmRemoval}
              onCancel={cancelRemoval}
            />
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              ref={saveRef}
              type="submit"
              pending={updateBooking.isPending}
              disabled={
                !hasChanges || !keepIsValid || confirming || referenceCleared
              }
            >
              {updateBooking.isPending ? text.saving : text.save}
            </Button>
            {!hasChanges && (
              <p className="text-sm text-stone-600">{text.unchanged}</p>
            )}
          </div>
        </fieldset>
      </form>
    </section>
  );
}

function RemovalConfirm({
  message,
  warning,
  pending,
  onConfirm,
  onCancel,
}: {
  message: string;
  warning: string | null;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const messageId = useId();
  const warningId = useId();

  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-labelledby={messageId}
      aria-describedby={warning ? warningId : undefined}
      className="flex flex-col gap-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900 outline-none"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel();
      }}
    >
      <p id={messageId} className="font-medium">
        {message}
      </p>
      {warning && <p id={warningId}>{warning}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="danger"
          size="sm"
          pending={pending}
          onClick={onConfirm}
        >
          {strings.bookings.edit.confirmRemoval.confirm}
        </Button>
        <Button variant="secondary" size="sm" onClick={onCancel}>
          {strings.bookings.confirm.cancel}
        </Button>
      </div>
    </div>
  );
}
