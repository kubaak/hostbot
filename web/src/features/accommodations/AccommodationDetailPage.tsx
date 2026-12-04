import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useRef } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router';
import { describeError, isApiError } from '@/api/errors';
import type { Accommodation } from '@/api/types';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { ConfirmAction } from '@/components/ui/confirm-action';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/states';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import {
  accommodationDefaults,
  accommodationFormSchema,
  isAddressCleared,
  toUpdateAccommodationRequest,
  type AccommodationFormValues,
} from './accommodation-form';
import { AccommodationFields } from './AccommodationFields';
import type { AccommodationsLocationState } from './AccommodationsPage';
import {
  useAccommodation,
  useDeleteAccommodation,
  useForgetAccommodation,
  useUpdateAccommodation,
} from './api';

export function AccommodationDetailPage() {
  const text = strings.accommodations.detail;
  useDocumentTitle(text.title);

  const { accommodationId = '' } = useParams();
  const accommodation = useAccommodation(accommodationId);

  const backLink = (
    <Link
      to="/app/accommodations"
      className={buttonVariants({ variant: 'secondary' })}
    >
      {text.backToAccommodations}
    </Link>
  );

  // Deleted, unknown and foreign accommodations are a 404 (the controller
  // turns a malformed ID into one too). That holds even with cached data:
  // there is nothing left to edit, for example after a delete in another tab.
  if (isApiError(accommodation.error, 'notFound')) {
    return (
      <EmptyState
        title={text.notFoundTitle}
        description={text.notFoundDescription}
        action={backLink}
      />
    );
  }

  // A failed background refetch keeps the data, so a draft isn't lost.
  if (accommodation.data === undefined) {
    if (!accommodation.isError) return <LoadingState />;

    return (
      <ErrorState
        error={accommodation.error}
        onRetry={() => void accommodation.refetch()}
      />
    );
  }

  return (
    <>
      <PageHeader title={text.title} actions={backLink} />

      {/* Keyed by the route's ID, so another accommodation starts with a
          fresh draft and mutation state. */}
      <div key={accommodationId} className="flex max-w-xl flex-col gap-6">
        {accommodation.isError && (
          <ErrorState
            error={accommodation.error}
            onRetry={() => void accommodation.refetch()}
          />
        )}
        <EditAccommodationForm
          accommodationId={accommodationId}
          accommodation={accommodation.data}
        />
        <DeleteAccommodationSection
          accommodationId={accommodationId}
          accommodation={accommodation.data}
        />
      </div>
    </>
  );
}

function EditAccommodationForm({
  accommodationId,
  accommodation,
}: {
  /** The ID from the route, which is what the query is keyed by. */
  accommodationId: string;
  accommodation: Accommodation;
}) {
  const text = strings.accommodations.detail;
  const updateAccommodation = useUpdateAccommodation(accommodationId);

  const defaults = accommodationDefaults(accommodation);
  const resolver = useMemo(
    () => zodResolver(accommodationFormSchema(accommodation.timeZone)),
    [accommodation.timeZone],
  );
  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm<AccommodationFormValues>({
    resolver,
    defaultValues: defaults,
    // When the accommodation is reloaded, fields the host hasn't touched
    // follow the new data; fields they have edited keep their draft.
    values: defaults,
    resetOptions: { keepDirtyValues: true },
  });

  const watched = useWatch({ control });
  const current: AccommodationFormValues = {
    ...defaults,
    ...watched,
    ubyport: { ...defaults.ubyport, ...watched.ubyport },
  };

  const hasChanges =
    toUpdateAccommodationRequest(accommodation, current) !== null;
  // Shown live: the API can't clear an address, so say so before submitting.
  const addressCleared = isAddressCleared(accommodation, current.address);
  const ubyportLocked = accommodation.ubyportConfig !== undefined;

  const onSubmit = handleSubmit((values) => {
    const request = toUpdateAccommodationRequest(accommodation, values);
    if (!request || isAddressCleared(accommodation, values.address)) return;

    updateAccommodation.mutate(request, {
      onSuccess: (updated) => {
        // Start clean: the form-wide keepDirtyValues must not apply here.
        reset(accommodationDefaults(updated), { keepDirtyValues: false });
      },
    });
  });

  // A 404 also reloads the accommodation, and the page then shows it is gone.
  // Said here too, in case that reload fails and the form stays.
  const error = updateAccommodation.isError ? updateAccommodation.error : null;
  const failure = !error
    ? null
    : isApiError(error, 'notFound')
      ? { summary: text.notSavedGone, details: [] }
      : describeError(error);

  // Disabling the fields drops focus to the page; put it back once saving ends.
  const saveRef = useRef<HTMLButtonElement>(null);
  const wasPending = useRef(false);
  const isPending = updateAccommodation.isPending;

  useEffect(() => {
    if (isPending) {
      wasPending.current = true;
      return;
    }
    if (!wasPending.current) return;
    wasPending.current = false;

    const active = document.activeElement;
    if (!active || active === document.body) saveRef.current?.focus();
  }, [isPending]);

  return (
    <form
      noValidate
      onSubmit={onSubmit}
      className="rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      {/* Read-only while saving: the response resets every field, which would
          erase anything typed in the meantime. */}
      <fieldset disabled={isPending} className="flex min-w-0 flex-col gap-5">
        {failure && (
          <Alert
            variant="error"
            title={failure.summary}
            details={failure.details}
          />
        )}
        {updateAccommodation.isSuccess && !hasChanges && (
          <Alert variant="success" title={text.saved} />
        )}

        <AccommodationFields
          register={register}
          errors={errors}
          ubyportEnabled={current.ubyportEnabled}
          ubyportLocked={ubyportLocked}
          addressError={addressCleared ? text.addressCannotClear : undefined}
          timeZoneHint={`${strings.accommodations.form.timeZoneHint} ${text.timeZoneHint}`}
        />

        <div className="flex flex-wrap items-center gap-3">
          <Button
            ref={saveRef}
            type="submit"
            pending={isPending}
            disabled={!hasChanges || addressCleared}
          >
            {isPending ? text.saving : text.save}
          </Button>
          {!hasChanges && (
            <p className="text-sm text-stone-600">{text.unchanged}</p>
          )}
        </div>
      </fieldset>
    </form>
  );
}

function DeleteAccommodationSection({
  accommodationId,
  accommodation,
}: {
  accommodationId: string;
  accommodation: Accommodation;
}) {
  const text = strings.accommodations.detail.delete;
  const navigate = useNavigate();
  const deleteAccommodation = useDeleteAccommodation(accommodationId);
  const forgetAccommodation = useForgetAccommodation();

  const onConfirm = () => {
    const { name } = accommodation;

    deleteAccommodation.mutate(undefined, {
      onSuccess: () => {
        // Dropped only after leaving: while this page is mounted, removing the
        // entry would refetch it straight into a 404. Replaced, so Back
        // doesn't return to the deleted accommodation.
        void Promise.resolve(
          navigate('/app/accommodations', {
            replace: true,
            state: { deletedName: name } satisfies AccommodationsLocationState,
          }),
        ).then(() => forgetAccommodation(accommodationId));
      },
    });
  };

  // A 404 reloads the accommodation, and the page then shows it is gone.
  const failure =
    deleteAccommodation.isError &&
    !isApiError(deleteAccommodation.error, 'notFound')
      ? describeError(deleteAccommodation.error)
      : null;

  return (
    <section
      aria-labelledby="delete-accommodation-title"
      className="flex flex-col gap-3 rounded-lg border border-stone-200 bg-white p-6 shadow-sm"
    >
      <h2 id="delete-accommodation-title" className="text-lg font-semibold">
        {text.title}
      </h2>
      <p className="text-sm text-stone-600">{text.description}</p>

      {failure && (
        <Alert
          variant="error"
          title={failure.summary}
          details={failure.details}
        />
      )}

      <div>
        <ConfirmAction
          label={text.action}
          message={text.message(accommodation.name)}
          confirmLabel={text.confirm}
          pendingLabel={text.pending}
          pending={deleteAccommodation.isPending}
          variant="danger"
          onConfirm={onConfirm}
        />
      </div>
    </section>
  );
}
