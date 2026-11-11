import { zodResolver } from '@hookform/resolvers/zod';
import { useId } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { describeError } from '@/api/errors';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { PageHeader } from '@/components/ui/page-header';
import { TextField } from '@/components/ui/text-field';
import { defaultTimeZone, timeZones } from '@/lib/time-zones';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import {
  accommodationFormSchema,
  toCreateAccommodationRequest,
  type AccommodationFormValues,
} from './accommodation-form';
import type { AccommodationsLocationState } from './AccommodationsPage';
import { useCreateAccommodation } from './api';

export function NewAccommodationPage() {
  const text = strings.accommodations.form;
  useDocumentTitle(text.title);

  const navigate = useNavigate();
  const createAccommodation = useCreateAccommodation();
  const timeZoneListId = useId();

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<AccommodationFormValues>({
    resolver: zodResolver(accommodationFormSchema),
    defaultValues: {
      name: '',
      address: '',
      timeZone: defaultTimeZone(),
      ubyportEnabled: false,
      ubyport: { accommodationId: '', accommodationCode: '', email: '' },
    },
  });

  const ubyportEnabled = useWatch({ control, name: 'ubyportEnabled' });

  // Input stays in the form on failure, so nothing has to be retyped.
  const onSubmit = handleSubmit((values) => {
    createAccommodation.mutate(toCreateAccommodationRequest(values), {
      onSuccess: (accommodation) => {
        void navigate('/app/accommodations', {
          state: {
            createdName: accommodation.name,
          } satisfies AccommodationsLocationState,
        });
      },
    });
  });

  const failure = createAccommodation.isError
    ? describeError(createAccommodation.error)
    : null;

  return (
    <>
      <PageHeader title={text.title} />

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

        <TextField
          label={text.name}
          error={errors.name?.message}
          {...register('name')}
        />
        <TextField
          label={text.address}
          optional
          autoComplete="street-address"
          error={errors.address?.message}
          {...register('address')}
        />
        <TextField
          label={text.timeZone}
          list={timeZoneListId}
          autoComplete="off"
          spellCheck={false}
          hint={text.timeZoneHint}
          error={errors.timeZone?.message}
          {...register('timeZone')}
        />
        <datalist id={timeZoneListId}>
          {timeZones.map((zone) => (
            <option key={zone} value={zone} />
          ))}
        </datalist>

        <fieldset className="flex flex-col gap-4 border-t border-stone-200 pt-5">
          <legend className="sr-only">{text.ubyport.toggle}</legend>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-primary"
              {...register('ubyportEnabled')}
            />
            <span>
              <span className="font-medium">{text.ubyport.toggle}</span>
              <span className="mt-0.5 block text-stone-600">
                {text.ubyport.description}
              </span>
            </span>
          </label>

          {ubyportEnabled && (
            <div className="flex flex-col gap-4 pl-7">
              <TextField
                label={text.ubyport.accommodationId}
                error={errors.ubyport?.accommodationId?.message}
                {...register('ubyport.accommodationId')}
              />
              <TextField
                label={text.ubyport.accommodationCode}
                error={errors.ubyport?.accommodationCode?.message}
                {...register('ubyport.accommodationCode')}
              />
              <TextField
                label={text.ubyport.email}
                type="email"
                error={errors.ubyport?.email?.message}
                {...register('ubyport.email')}
              />
            </div>
          )}
        </fieldset>

        <div className="flex gap-3">
          <Button type="submit" pending={createAccommodation.isPending}>
            {createAccommodation.isPending ? text.pending : text.submit}
          </Button>
          <Link
            to="/app/accommodations"
            className={buttonVariants({ variant: 'secondary' })}
          >
            {strings.common.cancel}
          </Link>
        </div>
      </form>
    </>
  );
}
