import { z } from 'zod';
import type {
  BookingDetail,
  CreateBookingRequest,
  GuestRegistration,
  LeadGuestSummary,
  UpdateBookingRequest,
} from '@/api/types';
import { strings } from '@/locales';

// Mirrors CreateBookingDto and UpdateBookingDto. The server stays
// authoritative; this only catches mistakes before a round trip.

export const MAX_REFERENCE_LENGTH = 100;
const MIN_GUESTS = 1;
const MAX_GUESTS = 50;

const text = strings.bookings.form;

const dateField = z.string().min(1, strings.errors.required);

const guestCountField = z
  .number({ error: text.guestCountInvalid })
  .int(text.guestCountInvalid)
  .min(MIN_GUESTS, text.guestCountInvalid)
  .max(MAX_GUESTS, text.guestCountInvalid);

const referenceField = z
  .string()
  .trim()
  .max(MAX_REFERENCE_LENGTH, strings.errors.tooLong(MAX_REFERENCE_LENGTH));

// The same limits as the given names and surname the lead guest prefills.
export const MAX_LEAD_FIRST_NAME_LENGTH = 150;
export const MAX_LEAD_LAST_NAME_LENGTH = 100;

const nameField = (max: number): z.ZodString =>
  z
    .string()
    .trim()
    .min(1, strings.errors.required)
    .max(max, strings.errors.tooLong(max));

const leadGuestFields = {
  leadGuestFirstName: nameField(MAX_LEAD_FIRST_NAME_LENGTH),
  leadGuestLastName: nameField(MAX_LEAD_LAST_NAME_LENGTH),
};

/** `YYYY-MM-DD` strings compare correctly as text. */
function checkDatesOrder(
  { checkIn, checkOut }: { checkIn: string; checkOut: string },
  context: z.RefinementCtx,
) {
  if (checkIn && checkOut && checkOut <= checkIn) {
    context.addIssue({
      code: 'custom',
      path: ['checkOut'],
      message: text.checkOutAfterCheckIn,
    });
  }
}

export const createBookingSchema = z
  .object({
    accommodationId: z.string().min(1, strings.errors.required),
    ...leadGuestFields,
    checkIn: dateField,
    checkOut: dateField,
    guestCount: guestCountField,
    externalReference: referenceField,
  })
  .superRefine(checkDatesOrder);

export type CreateBookingFormValues = z.infer<typeof createBookingSchema>;

export function toCreateBookingRequest(
  values: CreateBookingFormValues,
): CreateBookingRequest {
  return {
    leadGuest: {
      firstName: values.leadGuestFirstName,
      lastName: values.leadGuestLastName,
    },
    checkIn: values.checkIn,
    checkOut: values.checkOut,
    guestCount: values.guestCount,
    externalReference: values.externalReference || undefined,
  };
}

/** The lowest guest count: the lead guest plus the guests registered. */
export function minimumGuestCount(booking: BookingDetail): number {
  return booking.guestRegistrations.length + 1;
}

/**
 * The API cannot clear a reference (an empty string means "unchanged"), so
 * emptying one that exists would silently do nothing. Say so up front. The
 * guest count can't drop below the guests registered: the host releases
 * registrations first.
 */
export function createEditBookingSchema(booking: BookingDetail) {
  const hadReference = Boolean(booking.externalReference);
  const minimum = minimumGuestCount(booking);

  return z
    .object({
      ...leadGuestFields,
      checkIn: dateField,
      checkOut: dateField,
      guestCount: guestCountField,
      externalReference: referenceField,
    })
    .superRefine((values, context) => {
      checkDatesOrder(values, context);

      if (values.guestCount < minimum) {
        context.addIssue({
          code: 'custom',
          path: ['guestCount'],
          message: strings.bookings.edit.guestCountBelowRegistered(minimum),
        });
      }

      if (hadReference && values.externalReference === '') {
        context.addIssue({
          code: 'custom',
          path: ['externalReference'],
          message: strings.bookings.edit.referenceCannotClear,
        });
      }
    });
}

export type EditBookingFormValues = z.infer<
  ReturnType<typeof createEditBookingSchema>
>;

export function editDefaults(booking: BookingDetail): EditBookingFormValues {
  return {
    leadGuestFirstName: booking.leadGuest.firstName,
    leadGuestLastName: booking.leadGuest.lastName,
    checkIn: booking.checkIn,
    checkOut: booking.checkOut,
    guestCount: booking.guestCount,
    externalReference: booking.externalReference ?? '',
  };
}

/**
 * Only what differs from the loaded booking. Both dates travel together.
 * Returns null when nothing changed, because the API rejects an empty update.
 */
export function buildUpdateRequest(
  booking: BookingDetail,
  values: EditBookingFormValues,
): UpdateBookingRequest | null {
  const request: UpdateBookingRequest = {};

  if (
    values.checkIn !== booking.checkIn ||
    values.checkOut !== booking.checkOut
  ) {
    request.checkIn = values.checkIn;
    request.checkOut = values.checkOut;
  }

  // The API rejects an empty name, so a cleared field is left for validation
  // to report rather than sent.
  const firstName = values.leadGuestFirstName.trim();
  const lastName = values.leadGuestLastName.trim();

  if (
    firstName &&
    lastName &&
    (firstName !== booking.leadGuest.firstName ||
      lastName !== booking.leadGuest.lastName)
  ) {
    request.leadGuest = { firstName, lastName };
  }

  const reference = values.externalReference.trim();

  // An empty value can't be sent (it would mean "unchanged").
  if (reference && reference !== (booking.externalReference ?? '')) {
    request.externalReference = reference;
  }

  // NaN while the field is empty or half-typed counts as unchanged.
  if (
    Number.isInteger(values.guestCount) &&
    values.guestCount !== booking.guestCount
  ) {
    request.guestCount = values.guestCount;
  }

  return Object.keys(request).length > 0 ? request : null;
}

export function leadGuestName({
  firstName,
  lastName,
}: Pick<LeadGuestSummary, 'firstName' | 'lastName'>): string {
  return `${firstName} ${lastName}`;
}

export function guestName({ details }: GuestRegistration): string {
  return `${details.givenNames} ${details.surname}`.trim();
}
