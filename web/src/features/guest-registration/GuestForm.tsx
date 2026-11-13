import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { guestFieldLimits, guestSchema } from './guest-schema';
import type { GuestDetails, GuestInput, IsoDateTime } from '@/api/types';
import { describeError, isApiError } from '@/api/errors';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { TextField } from '@/components/ui/text-field';
import { guestText as text } from './text';

/** The slot's `updatedAt`, or null if it was never saved. */
type Version = IsoDateTime | null;

const isVersion = (value: unknown): value is Version =>
  value === null || typeof value === 'string';

function defaults(details?: GuestDetails): GuestInput {
  return {
    surname: '',
    givenNames: '',
    dateOfBirth: '',
    citizenshipCode: '',
    purposeCode: '',
    hasPermanentResidenceInCzechRepublic: false,
    isBusinessStay: false,
    ...details,
    documentNumber: details?.documentNumber ?? '',
    visaNumber: details?.visaNumber ?? '',
    permanentHomeAddress: details?.permanentHomeAddress ?? '',
  };
}

export function GuestForm({
  details,
  version = null,
  readOnly = false,
  onSave,
  onReload,
}: {
  details?: GuestDetails;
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
    formState: { errors, isSubmitting, isDirty },
  } = useForm<GuestInput>({
    resolver: zodResolver(guestSchema),
    defaultValues: defaults(details),
  });
  const incoming = JSON.stringify({ details, version });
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
      reset(defaults(details));
      baseVersion.current = version;
    }
  }, [details, version, incoming, isDirty, isSubmitting, reset]);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [reloading, setReloading] = useState(false);
  const statusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (saved || error) statusRef.current?.focus();
  }, [saved, error]);
  const failure = error ? describeError(error) : null;
  const fields = [
    'surname',
    'givenNames',
    'dateOfBirth',
    'citizenshipCode',
    'purposeCode',
    'documentNumber',
    'visaNumber',
    'permanentHomeAddress',
  ] as const;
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
                  onClick={() => setFocus(key as keyof GuestInput)}
                >
                  {text.labels[key as keyof GuestInput]}
                </button>
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {isApiError(error, 'conflict') && onReload && (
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
                {Object.entries(text.labels).map(([name, label]) => {
                  const value = details[name as keyof GuestDetails];
                  return (
                    <div key={name}>
                      <dt className="text-stone-600">{label}</dt>
                      <dd>
                        {typeof value === 'boolean'
                          ? value
                            ? text.yes
                            : text.no
                          : value || text.empty}
                      </dd>
                    </div>
                  );
                })}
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
        {fields.map((name) => (
          <TextField
            key={name}
            label={text.labels[name]}
            type={name === 'dateOfBirth' ? 'date' : 'text'}
            optional={name === 'visaNumber'}
            maxLength={
              name === 'dateOfBirth' ? undefined : guestFieldLimits[name]
            }
            hint={
              name === 'citizenshipCode'
                ? text.citizenshipHint
                : name === 'purposeCode'
                  ? text.purposeHint
                  : undefined
            }
            error={errors[name]?.message}
            {...register(name)}
          />
        ))}
        {(
          ['hasPermanentResidenceInCzechRepublic', 'isBusinessStay'] as const
        ).map((name) => (
          <label key={name} className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-primary"
              {...register(name)}
            />
            {text.labels[name]}
          </label>
        ))}
        {!readOnly && (
          <Button type="submit" pending={isSubmitting}>
            {isSubmitting ? text.saving : text.save}
          </Button>
        )}
      </fieldset>
    </form>
  );
}
