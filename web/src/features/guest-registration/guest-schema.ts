import { z } from 'zod';
import type { CitizenshipCode, GuestInput, PurposeCode } from '@/api/types';
import { guestText as text } from './text';

/** Mirrors the backend GuestDto limits; also used for the inputs' maxLength. */
export const guestFieldLimits = {
  surname: 100,
  givenNames: 150,
  documentNumber: 100,
  visaNumber: 100,
  permanentHomeAddress: 500,
} as const;

const required = (max: number) =>
  z.string().trim().min(1, text.required).max(max);

/** The codes the API accepts, taken from the display-name map's keys. */
export const citizenshipCodes = Object.keys(
  text.citizenships,
) as CitizenshipCode[];

/**
 * The purpose codes the API accepts, in code order. Sorted explicitly because
 * Object.keys lists integer-like keys ('10') before others ('00').
 */
export const purposeCodes = (
  Object.keys(text.purposes) as PurposeCode[]
).sort();

const isPurposeCode = (value: string | undefined): value is PurposeCode =>
  purposeCodes.includes(value as PurposeCode);

/**
 * Form values: citizenship and purpose start unselected ('') and the
 * permanent-residence answer unanswered (null), so a guest has to pick them.
 * The schema narrows the selects' strings to their code types.
 */
export type GuestFormValues = Omit<
  GuestInput,
  'citizenshipCode' | 'purposeCode' | 'hasPermanentResidenceInCzechRepublic'
> & {
  citizenshipCode: string;
  purposeCode?: string;
  hasPermanentResidenceInCzechRepublic: boolean | null;
};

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
    citizenshipCode: z
      .string()
      .pipe(z.enum(citizenshipCodes, text.citizenshipError)),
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
  // Purpose of stay only applies without Czech permanent residence, so it is
  // checked here rather than on the field, where a hidden value would block
  // the save. Checked even while other fields fail, so every error shows.
  .refine(
    (guest) =>
      guest.hasPermanentResidenceInCzechRepublic !== false ||
      isPurposeCode(guest.purposeCode),
    { path: ['purposeCode'], message: text.purposeError, when: () => true },
  )
  // Hidden fields keep their values in the form, so drop them here.
  .transform(({ purposeCode, visaNumber, ...guest }): GuestInput =>
    guest.hasPermanentResidenceInCzechRepublic
      ? guest
      : {
          ...guest,
          // Always a code here: the refine above rejects anything else.
          purposeCode: isPurposeCode(purposeCode) ? purposeCode : undefined,
          visaNumber,
        },
  );
