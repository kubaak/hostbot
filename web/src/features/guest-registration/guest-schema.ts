import { z } from 'zod';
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
export const guestSchema = z.object({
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
  purposeCode: z.string().regex(/^\d{2}$/, text.purposeError),
  documentNumber: required(guestFieldLimits.documentNumber),
  visaNumber: z.string().trim().max(guestFieldLimits.visaNumber).optional(),
  permanentHomeAddress: required(guestFieldLimits.permanentHomeAddress),
  hasPermanentResidenceInCzechRepublic: z.boolean(),
  isBusinessStay: z.boolean(),
});
