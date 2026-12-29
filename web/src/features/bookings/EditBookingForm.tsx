import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { describeError, isApiError } from '@/api/errors';
import type { BookingDetail, UpdateBookingRequest } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { strings } from '@/locales';
import { useUpdateBooking } from './api';
import {
  buildUpdateRequest,
  createEditBookingSchema,
  editDefaults,
  minimumGuestCount,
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

  const request = buildUpdateRequest(booking, {
    leadGuestFirstName:
      values.leadGuestFirstName ?? booking.leadGuest.firstName,
    leadGuestLastName: values.leadGuestLastName ?? booking.leadGuest.lastName,
    checkIn: values.checkIn ?? booking.checkIn,
    checkOut: values.checkOut ?? booking.checkOut,
    guestCount: values.guestCount ?? booking.guestCount,
    externalReference: values.externalReference ?? '',
  });
  const hasChanges = request !== null;

  // Shown live: the API can't clear a reference, so say so before submitting.
  const referenceCleared =
    Boolean(booking.externalReference) &&
    (values.externalReference ?? '').trim() === '';
  const referenceError =
    errors.externalReference?.message ??
    (referenceCleared ? text.referenceCannotClear : undefined);

  const onSubmit = handleSubmit((formValues) => {
    const next = buildUpdateRequest(booking, formValues);

    if (!next || referenceCleared) return;

    send(next);
  });

  const send = (next: UpdateBookingRequest) => {
    updateBooking.mutate(next, {
      onSuccess: (updated) => {
        // Start clean: the form-wide keepDirtyValues must not apply here.
        reset(editDefaults(updated), { keepDirtyValues: false });
      },
    });
  };

  const error = updateBooking.isError ? updateBooking.error : null;
  const conflict = isApiError(error, 'conflict');
  const failure =
    error && !conflict
      ? isApiError(error, 'notFound')
        ? { summary: text.notEditableNow, details: [] as string[] }
        : describeError(error)
      : null;

  // Disabling the fields drops focus to the page; put it back once saving
  // ends: on the save button after a failure, else on the title.
  const saveRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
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
      (failed ? saveRef : titleRef).current?.focus();
    }
  }, [isPending, failed]);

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
            hint={text.guestCountHint(minimumGuestCount(booking))}
            error={errors.guestCount?.message}
            {...register('guestCount', { valueAsNumber: true })}
          />

          <div className="flex flex-wrap items-center gap-3">
            <Button
              ref={saveRef}
              type="submit"
              pending={updateBooking.isPending}
              disabled={!hasChanges || referenceCleared}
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
