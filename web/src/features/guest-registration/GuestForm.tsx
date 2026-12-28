import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useId, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import {
  citizenshipCodes,
  guestFieldLimits,
  purposeCodes,
  guestSchema,
  type GuestFormValues,
} from './guest-schema';
import type { GuestDetails, GuestInput, IsoDateTime } from '@/api/types';
import { describeError, isConcurrentChange } from '@/api/errors';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { RequiredMarker } from '@/components/ui/field-label';
import { SelectField } from '@/components/ui/select-field';
import { TextField } from '@/components/ui/text-field';
import { guestText as text } from './text';

/** The slot's `updatedAt`, or null if it was never saved. */
type Version = IsoDateTime | null;

const isVersion = (value: unknown): value is Version =>
  value === null || typeof value === 'string';

/** Code fields shown as selects: a placeholder, then the labelled codes. */
const selects = {
  // Alphabetical by display name.
  citizenshipCode: {
    placeholder: text.citizenshipPlaceholder,
    options: citizenshipCodes
      .map((code) => ({ code, label: text.citizenships[code] }))
      .sort((a, b) => a.label.localeCompare(b.label, 'en')),
  },
  // In code order.
  purposeCode: {
    placeholder: text.purposePlaceholder,
    options: purposeCodes.map((code) => ({
      code,
      label: text.purposes[code],
    })),
  },
};

const isSelect = (name: string): name is keyof typeof selects =>
  name in selects;

/** A saved value as shown to people: labels for codes, Yes/No for booleans. */
function displayValue(details: GuestDetails, name: keyof GuestDetails) {
  if (name === 'citizenshipCode') return text.citizenships[details[name]];
  if (name === 'purposeCode' && details[name])
    return text.purposes[details[name]];
  const value = details[name];
  if (typeof value === 'boolean') return value ? text.yes : text.no;
  return value || text.empty;
}

/** A name known before the details: the lead guest's. */
export type GuestName = Pick<GuestDetails, 'surname' | 'givenNames'>;

function defaults(details?: GuestDetails, name?: GuestName): GuestFormValues {
  return {
    surname: name?.surname ?? '',
    givenNames: name?.givenNames ?? '',
    dateOfBirth: '',
    citizenshipCode: '',
    hasPermanentResidenceInCzechRepublic: null,
    ...details,
    purposeCode: details?.purposeCode ?? '',
    documentNumber: details?.documentNumber ?? '',
    visaNumber: details?.visaNumber ?? '',
    permanentHomeAddress: details?.permanentHomeAddress ?? '',
  };
}

export function GuestForm({
  details,
  name,
  version = null,
  readOnly = false,
  onSave,
  onReload,
}: {
  details?: GuestDetails;
  /** The name to start from when there are no details yet. */
  name?: GuestName;
  /** Version of `details`, sent back as the save precondition. */
  version?: Version;
  readOnly?: boolean;
  /**
   * Receives the version the draft is based on, which is not necessarily the
   * latest `version` prop: a refresh while dirty keeps the draft and its base.
   * Resolve with the saved version so the next save is based on it.
   */
  onSave: (
    body: GuestInput,
    expectedUpdatedAt: Version,
  ) => Promise<Version | void>;
  /** Resolve with the reviewed version; saving after review is based on it. */
  onReload?: () => Promise<Version | void>;
}) {
  // Refresh pristine fields while preserving drafts and in-flight saves.
  const {
    register,
    handleSubmit,
    reset,
    setFocus,
    control,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<GuestFormValues, unknown, GuestInput>({
    resolver: zodResolver(guestSchema),
    defaultValues: defaults(details, name),
  });
  const incoming = JSON.stringify({ details, name, version });
  const lastSeenDetails = useRef(incoming);
  // The version the current draft started from. It only moves when the form
  // adopts other details, so a background refresh cannot move it forward.
  const baseVersion = useRef(version);
  useEffect(() => {
    if (incoming === lastSeenDetails.current) return;
    // Consume updates even while dirty/submitting, so becoming pristine after
    // a successful save cannot reset the new draft to an older response.
    lastSeenDetails.current = incoming;
    if (!isDirty && !isSubmitting) {
      reset(defaults(details, name));
      baseVersion.current = version;
    }
  }, [details, name, version, incoming, isDirty, isSubmitting, reset]);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [reloading, setReloading] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (saved || error) statusRef.current?.focus();
  }, [saved, error]);
  const residenceId = useId();
  const hasPermanentResidence = useWatch({
    control,
    name: 'hasPermanentResidenceInCzechRepublic',
  });
  const failure = error ? describeError(error) : null;
  // Display order. Purpose of stay and visa only apply without Czech
  // permanent residence, so they show once the guest answers No.
  const fields = [
    'givenNames',
    'surname',
    'dateOfBirth',
    'permanentHomeAddress',
    'citizenshipCode',
    'documentNumber',
    'hasPermanentResidenceInCzechRepublic',
    ...(hasPermanentResidence === false
      ? (['purposeCode', 'visaNumber'] as const)
      : []),
  ] as const;
  const hints: Partial<Record<(typeof fields)[number], string>> = {
    permanentHomeAddress: text.addressHint,
  };
  return (
    <form
      noValidate
      autoComplete="off"
      // Built per submit, so the handler reading baseVersion is never created
      // during render.
      onSubmit={(event) =>
        void handleSubmit(async (body) => {
          setError(null);
          setSaved(false);
          // A later conflict must not show details from an earlier reload.
          setReviewing(false);
          try {
            const saved = await onSave(body, baseVersion.current);
            reset(body);
            if (isVersion(saved)) baseVersion.current = saved;
            setSaved(true);
          } catch (cause) {
            setError(cause);
          }
        })(event)
      }
      className="flex flex-col gap-5"
    >
      <div ref={statusRef} tabIndex={-1}>
        {failure && (
          <Alert
            variant="error"
            title={failure.summary}
            details={failure.details}
          />
        )}
        {saved && <Alert variant="success" title={text.saved} />}
      </div>
      {Object.keys(errors).length > 0 && (
        <Alert variant="error" title={text.invalid}>
          <ul>
            {Object.keys(errors).map((key) => (
              <li key={key}>
                <button
                  type="button"
                  className="underline"
                  onClick={() => setFocus(key as keyof GuestFormValues)}
                >
                  {text.labels[key as keyof GuestInput]}
                </button>
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {isConcurrentChange(error) && onReload && (
        <>
          <Button
            variant="secondary"
            pending={reloading}
            onClick={() => {
              setReloading(true);
              void onReload()
                .then((reviewed) => {
                  if (isVersion(reviewed)) baseVersion.current = reviewed;
                  setReviewing(true);
                })
                .catch((cause: unknown) => setError(cause))
                .finally(() => setReloading(false));
            }}
          >
            {text.reload}
          </Button>
          {reviewing && details && (
            <section aria-label={text.latest}>
              <h2 className="font-semibold">{text.latest}</h2>
              <dl className="mt-2 grid gap-2 text-sm">
                {Object.entries(text.labels).map(([name, label]) => (
                  <div key={name}>
                    <dt className="text-stone-600">{label}</dt>
                    <dd>{displayValue(details, name as keyof GuestDetails)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </>
      )}
      {readOnly && <Alert title={text.readOnly} />}
      <fieldset
        disabled={readOnly || isSubmitting}
        className="flex min-w-0 flex-col gap-5"
      >
        {fields.map((name) =>
          name === 'hasPermanentResidenceInCzechRepublic' ? (
            <Controller
              key={name}
              name={name}
              control={control}
              render={({ field, fieldState }) => (
                <div
                  role="radiogroup"
                  aria-labelledby={`${residenceId}-label`}
                  aria-required="true"
                  aria-invalid={fieldState.error ? true : undefined}
                  aria-describedby={
                    fieldState.error ? `${residenceId}-error` : undefined
                  }
                  className="flex flex-col gap-1.5"
                >
                  <div
                    id={`${residenceId}-label`}
                    className="text-sm font-medium text-stone-800"
                  >
                    {text.labels[name]}
                    <RequiredMarker />
                  </div>
                  <div className="flex gap-6">
                    {([true, false] as const).map((option) => (
                      <label
                        key={String(option)}
                        className="flex items-center gap-2"
                      >
                        <input
                          type="radio"
                          name={field.name}
                          // Lets the error summary focus the first option.
                          ref={option ? field.ref : undefined}
                          checked={field.value === option}
                          onChange={() => field.onChange(option)}
                          onBlur={field.onBlur}
                          className="size-4 accent-primary"
                        />
                        {option ? text.yes : text.no}
                      </label>
                    ))}
                  </div>
                  {fieldState.error && (
                    <p
                      id={`${residenceId}-error`}
                      className="text-sm font-medium text-red-700"
                    >
                      {fieldState.error.message}
                    </p>
                  )}
                </div>
              )}
            />
          ) : isSelect(name) ? (
            <SelectField
              key={name}
              label={text.labels[name]}
              error={errors[name]?.message}
              {...register(name)}
            >
              <option value="">{selects[name].placeholder}</option>
              {selects[name].options.map(({ code, label }) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </SelectField>
          ) : (
            <TextField
              key={name}
              label={text.labels[name]}
              type={name === 'dateOfBirth' ? 'date' : 'text'}
              optional={name === 'visaNumber'}
              maxLength={
                name === 'dateOfBirth' ? undefined : guestFieldLimits[name]
              }
              hint={hints[name]}
              error={errors[name]?.message}
              {...register(name)}
            />
          ),
        )}
        {!readOnly && (
          <Button type="submit" pending={isSubmitting}>
            {isSubmitting ? text.saving : text.save}
          </Button>
        )}
      </fieldset>
    </form>
  );
}
