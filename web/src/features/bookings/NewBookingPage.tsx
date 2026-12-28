import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useId, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { describeError } from '@/api/errors';
import type { Accommodation } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { PageHeader } from '@/components/ui/page-header';
import { SelectField } from '@/components/ui/select-field';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { TextField } from '@/components/ui/text-field';
import { useAccommodations } from '@/features/accommodations/api';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import { useCreateBooking } from './api';
import {
  createBookingSchema,
  toCreateBookingRequest,
  type CreateBookingFormValues,
} from './booking-form';
import { TokenLinkPanel } from '@/components/TokenLinkPanel';

export function NewBookingPage() {
  const text = strings.bookings.form;
  useDocumentTitle(text.createTitle);

  const accommodations = useAccommodations();
  // The mutation lives on the page, not the form: its callbacks must still
  // run if the form unmounts while the request is in flight.
  const createBooking = useCreateBooking();
  // Held in component state only, so it never reaches the cache or the URL.
  // It lives here, above the accommodations query, so nothing that query does
  // can remove the one-time link from the screen.
  const [created, setCreated] = useState<CreatedBooking | null>(null);

  if (created) {
    return (
      <>
        <PageHeader title={text.createTitle} />
        <CreatedPanel created={created} />
      </>
    );
  }

  const list = accommodations.data;

  return (
    <>
      <PageHeader title={text.createTitle} />

      {list === undefined ? (
        accommodations.isError ? (
          <ErrorState
            error={accommodations.error}
            onRetry={() => void accommodations.refetch()}
          />
        ) : (
          <LoadingState />
        )
      ) : list.length === 0 ? (
        <EmptyState
          title={text.noAccommodationsTitle}
          description={text.noAccommodationsDescription}
          action={
            <Link to="/app/accommodations/new" className={buttonVariants()}>
              {text.addAccommodation}
            </Link>
          }
        />
      ) : (
        <>
          {accommodations.isError && (
            <ErrorState
              error={accommodations.error}
              onRetry={() => void accommodations.refetch()}
            />
          )}
          <NewBookingForm
            accommodations={list}
            createBooking={createBooking}
            onCreated={setCreated}
          />
        </>
      )}
    </>
  );
}

interface CreatedBooking {
  bookingId: string;
  coordinatorToken: string;
}

function CreatedPanel({ created }: { created: CreatedBooking }) {
  const resultRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    resultRef.current?.focus();
  }, []);

  return (
    <section
      aria-labelledby="booking-created-title"
      className="flex max-w-xl flex-col gap-4 rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      <div>
        <h2
          id="booking-created-title"
          ref={resultRef}
          tabIndex={-1}
          className="text-lg font-semibold outline-none"
        >
          {strings.bookings.created.title}
        </h2>
        <p className="mt-1 text-sm text-stone-600">
          {strings.bookings.created.description}
        </p>
      </div>
      <TokenLinkPanel kind="coordinator" token={created.coordinatorToken} />
      <div className="flex flex-wrap gap-3">
        <Link
          to={`/app/bookings/${created.bookingId}`}
          className={buttonVariants()}
        >
          {strings.bookings.viewBooking}
        </Link>
        <Link
          to="/app/bookings"
          className={buttonVariants({ variant: 'secondary' })}
        >
          {strings.bookings.backToBookings}
        </Link>
      </div>
    </section>
  );
}

function NewBookingForm({
  accommodations,
  createBooking,
  onCreated,
}: {
  accommodations: Accommodation[];
  createBooking: ReturnType<typeof useCreateBooking>;
  onCreated: (created: CreatedBooking) => void;
}) {
  const text = strings.bookings.form;
  const leadGuestHintId = useId();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CreateBookingFormValues>({
    resolver: zodResolver(createBookingSchema),
    defaultValues: {
      accommodationId:
        accommodations.length === 1 ? (accommodations[0]?.id ?? '') : '',
      leadGuestFirstName: '',
      leadGuestLastName: '',
      checkIn: '',
      checkOut: '',
      guestCount: 1,
      externalReference: '',
    },
  });

  // Input stays in the form on failure, so nothing has to be retyped.
  const onSubmit = handleSubmit((values) => {
    createBooking.mutate(
      {
        accommodationId: values.accommodationId,
        body: toCreateBookingRequest(values),
      },
      {
        onSuccess: (booking) => {
          onCreated({
            bookingId: booking.id,
            coordinatorToken: booking.coordinatorToken,
          });
          // Drop the token from the mutation cache as well.
          createBooking.reset();
        },
      },
    );
  });

  const failure = createBooking.isError
    ? describeError(createBooking.error)
    : null;

  return (
    <form
      noValidate
      onSubmit={onSubmit}
      className="flex max-w-xl flex-col gap-5 rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      {failure && (
        <Alert
          variant="error"
          title={failure.summary}
          details={failure.details}
        />
      )}

      <SelectField
        label={text.accommodation}
        error={errors.accommodationId?.message}
        {...register('accommodationId')}
      >
        <option value="">{text.choosePlaceholder}</option>
        {accommodations.map((accommodation) => (
          <option key={accommodation.id} value={accommodation.id}>
            {accommodation.name}
          </option>
        ))}
      </SelectField>

      <fieldset
        aria-describedby={leadGuestHintId}
        className="flex min-w-0 flex-col gap-2"
      >
        <legend className="mb-1 text-sm font-medium">{text.leadGuest}</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label={text.leadGuestFirstName}
            autoComplete="off"
            error={errors.leadGuestFirstName?.message}
            {...register('leadGuestFirstName')}
          />
          <TextField
            label={text.leadGuestLastName}
            autoComplete="off"
            error={errors.leadGuestLastName?.message}
            {...register('leadGuestLastName')}
          />
        </div>
        <p id={leadGuestHintId} className="text-sm text-stone-600">
          {text.leadGuestHint}
        </p>
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label={text.checkIn}
          type="date"
          error={errors.checkIn?.message}
          {...register('checkIn')}
        />
        <TextField
          label={text.checkOut}
          type="date"
          error={errors.checkOut?.message}
          {...register('checkOut')}
        />
      </div>

      <TextField
        label={text.guestCount}
        type="number"
        inputMode="numeric"
        min={1}
        max={50}
        hint={text.guestCountHint}
        error={errors.guestCount?.message}
        {...register('guestCount', { valueAsNumber: true })}
      />

      <TextField
        label={text.externalReference}
        optional
        hint={text.externalReferenceHint}
        autoComplete="off"
        error={errors.externalReference?.message}
        {...register('externalReference')}
      />

      <div className="flex gap-3">
        <Button type="submit" pending={createBooking.isPending}>
          {createBooking.isPending ? text.creating : text.create}
        </Button>
        <Link
          to="/app/bookings"
          className={buttonVariants({ variant: 'secondary' })}
        >
          {strings.common.cancel}
        </Link>
      </div>
    </form>
  );
}
