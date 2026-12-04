import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { describeError } from '@/api/errors';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { buttonVariants } from '@/components/ui/button-variants';
import { PageHeader } from '@/components/ui/page-header';
import { useDocumentTitle } from '@/lib/use-document-title';
import { strings } from '@/locales';
import {
  accommodationDefaults,
  accommodationFormSchema,
  toCreateAccommodationRequest,
  type AccommodationFormValues,
} from './accommodation-form';
import { AccommodationFields } from './AccommodationFields';
import type { AccommodationsLocationState } from './AccommodationsPage';
import { useCreateAccommodation } from './api';

export function NewAccommodationPage() {
  const text = strings.accommodations.form;
  useDocumentTitle(text.title);

  const navigate = useNavigate();
  const createAccommodation = useCreateAccommodation();

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
  } = useForm<AccommodationFormValues>({
    resolver: zodResolver(accommodationFormSchema()),
    defaultValues: accommodationDefaults(),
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

        <AccommodationFields
          register={register}
          errors={errors}
          ubyportEnabled={ubyportEnabled}
        />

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
