import { useId } from 'react';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { TextField } from '@/components/ui/text-field';
import { cn } from '@/lib/cn';
import { timeZones } from '@/lib/time-zones';
import { strings } from '@/locales';
import type { AccommodationFormValues } from './accommodation-form';

interface AccommodationFieldsProps {
  register: UseFormRegister<AccommodationFormValues>;
  errors: FieldErrors<AccommodationFormValues>;
  /** Shows the UbyPort fields; the form's watched `ubyportEnabled`. */
  ubyportEnabled: boolean;
  /**
   * A saved UbyPort config can be changed but not removed, so the edit form
   * replaces the toggle with a heading and always shows the fields.
   */
  ubyportLocked?: boolean;
  /** Overrides the address error, for rules that live outside the schema. */
  addressError?: string;
  timeZoneHint?: string;
}

/** The fields shared by the create and edit accommodation forms. */
export function AccommodationFields({
  register,
  errors,
  ubyportEnabled,
  ubyportLocked = false,
  addressError,
  timeZoneHint,
}: AccommodationFieldsProps) {
  const text = strings.accommodations.form;
  const timeZoneListId = useId();
  const ubyportHeadingId = useId();

  return (
    <>
      <TextField
        label={text.name}
        error={errors.name?.message}
        {...register('name')}
      />
      <TextField
        label={text.address}
        optional
        autoComplete="street-address"
        error={errors.address?.message ?? addressError}
        {...register('address')}
      />
      <TextField
        label={text.timeZone}
        list={timeZoneListId}
        autoComplete="off"
        spellCheck={false}
        hint={timeZoneHint ?? text.timeZoneHint}
        error={errors.timeZone?.message}
        {...register('timeZone')}
      />
      <datalist id={timeZoneListId}>
        {timeZones.map((zone) => (
          <option key={zone} value={zone} />
        ))}
      </datalist>

      <fieldset
        aria-labelledby={ubyportLocked ? ubyportHeadingId : undefined}
        className="flex flex-col gap-4 border-t border-stone-200 pt-5"
      >
        {ubyportLocked ? (
          <div>
            <p id={ubyportHeadingId} className="text-sm font-medium">
              {text.ubyport.heading}
            </p>
            <p className="mt-0.5 text-sm text-stone-600">
              {text.ubyport.cannotRemove}
            </p>
          </div>
        ) : (
          <>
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
          </>
        )}

        {(ubyportEnabled || ubyportLocked) && (
          <div className={cn('flex flex-col gap-4', !ubyportLocked && 'pl-7')}>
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
    </>
  );
}
