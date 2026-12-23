import { z } from 'zod';
import type { GuestInput } from '@/api/types';
import { guestText as text } from './text';

/** Mirrors the backend GuestDto limits; also used for the inputs' maxLength. */
export const guestFieldLimits = {
  surname: 100,
  givenNames: 150,
  citizenshipCode: 3,
  purposeCode: 2,
  documentNumber: 100,
  visaNumber: 100,
  permanentHomeAddress: 500,
} as const;

const required = (max: number) =>
  z.string().trim().min(1, text.required).max(max);

/**
 * Form values: the permanent-residence answer starts unanswered (null), so a
 * guest has to pick Yes or No.
 */
export type GuestFormValues = Omit<
  GuestInput,
  'hasPermanentResidenceInCzechRepublic'
> & { hasPermanentResidenceInCzechRepublic: boolean | null };

export const guestSchema = z
  .object({
    surname: required(guestFieldLimits.surname),
    givenNames: required(guestFieldLimits.givenNames),
    dateOfBirth: z
      .string()
      .refine(
        (value) =>
          /^\d{4}-\d{2}-\d{2}$/.test(value) &&
          !Number.isNaN(Date.parse(value)) &&
          new Date(value).toISOString().slice(0, 10) === value,
        text.dateError,
      ),
    citizenshipCode: z.string().regex(/^[A-Z]{3}$/, text.citizenshipError),
    purposeCode: z.string().optional(),
    documentNumber: required(guestFieldLimits.documentNumber),
    visaNumber: z.string().trim().max(guestFieldLimits.visaNumber).optional(),
    permanentHomeAddress: required(guestFieldLimits.permanentHomeAddress),
    hasPermanentResidenceInCzechRepublic: z
      .boolean()
      .nullable()
      .refine((value) => value !== null, text.required)
      .transform((value) => value === true),
  })
  // Purpose of stay only applies without Czech permanent residence. Checked
  // even while other fields fail, so every error shows at once.
  .refine(
    (guest) =>
      guest.hasPermanentResidenceInCzechRepublic !== false ||
      /^\d{2}$/.test(guest.purposeCode ?? ''),
    { path: ['purposeCode'], message: text.purposeError, when: () => true },
  )
  // Hidden fields keep their values in the form, so drop them here.
  .transform(({ purposeCode, visaNumber, ...guest }): GuestInput =>
    guest.hasPermanentResidenceInCzechRepublic
      ? guest
      : { ...guest, purposeCode, visaNumber },
  );
