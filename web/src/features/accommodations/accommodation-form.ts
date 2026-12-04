import { z } from 'zod';
import type {
  Accommodation,
  CreateAccommodationRequest,
  UbyportConfig,
  UpdateAccommodationRequest,
} from '@/api/types';
import { defaultTimeZone, isSupportedTimeZone } from '@/lib/time-zones';
import { strings } from '@/locales';

// Mirrors CreateAccommodationDto and UbyportConfigDto. The server stays
// authoritative; this only catches mistakes before a round trip.

const requiredText = (max: number) =>
  z
    .string()
    .trim()
    .min(1, strings.errors.required)
    .max(max, strings.errors.tooLong(max));

const optionalText = (max: number) =>
  z.string().trim().max(max, strings.errors.tooLong(max));

/**
 * When editing, pass the saved time zone: it is accepted as is, even if this
 * browser doesn't list it. The API takes any string, and engines name some
 * zones differently (`Europe/Kiev` and `Europe/Kyiv`), so an untouched zone
 * must not block other changes. A changed one has to come from the list.
 */
export const accommodationFormSchema = (savedTimeZone?: string) =>
  z
    .object({
      name: requiredText(200),
      address: optionalText(500),
      timeZone: z
        .string()
        .trim()
        .refine(
          (zone) => zone === savedTimeZone || isSupportedTimeZone(zone),
          strings.accommodations.form.timeZoneInvalid,
        ),
      ubyportEnabled: z.boolean(),
      // Only trimmed here. Every UbyPort rule lives in superRefine below, gated
      // on the toggle: a rule here would still run while the section is hidden,
      // and its error would block submission with nothing visible to fix.
      ubyport: z.object({
        accommodationId: z.string().trim(),
        accommodationCode: z.string().trim(),
        email: z.string().trim(),
      }),
    })
    .superRefine(({ ubyportEnabled, ubyport }, context) => {
      if (!ubyportEnabled) return;

      const fail = (field: keyof typeof ubyport, message: string) =>
        context.addIssue({ code: 'custom', path: ['ubyport', field], message });

      // UbyPort details are all-or-nothing, but only once the section is on.
      for (const field of ['accommodationId', 'accommodationCode'] as const) {
        if (!ubyport[field]) fail(field, strings.errors.required);
        else if (ubyport[field].length > 100) {
          fail(field, strings.errors.tooLong(100));
        }
      }

      if (!ubyport.email) fail('email', strings.errors.required);
      else if (ubyport.email.length > 320) {
        fail('email', strings.errors.tooLong(320));
      } else if (!z.email().safeParse(ubyport.email).success) {
        fail('email', strings.errors.email);
      }
    });

export type AccommodationFormValues = z.infer<
  ReturnType<typeof accommodationFormSchema>
>;

export function toCreateAccommodationRequest(
  values: AccommodationFormValues,
): CreateAccommodationRequest {
  return {
    name: values.name,
    address: values.address || undefined,
    timeZone: values.timeZone,
    ubyportConfig: values.ubyportEnabled ? values.ubyport : undefined,
  };
}

/** Form values for a new accommodation, or the current one when editing. */
export function accommodationDefaults(
  accommodation?: Accommodation,
): AccommodationFormValues {
  return {
    name: accommodation?.name ?? '',
    address: accommodation?.address ?? '',
    timeZone: accommodation?.timeZone ?? defaultTimeZone(),
    ubyportEnabled: accommodation?.ubyportConfig !== undefined,
    ubyport: {
      accommodationId: accommodation?.ubyportConfig?.accommodationId ?? '',
      accommodationCode: accommodation?.ubyportConfig?.accommodationCode ?? '',
      email: accommodation?.ubyportConfig?.email ?? '',
    },
  };
}

/**
 * The API can't clear an address: an empty one is dropped before it is
 * saved. The edit form says so instead of silently keeping the old one.
 */
export function isAddressCleared(
  accommodation: Accommodation,
  address: string,
): boolean {
  return Boolean(accommodation.address) && address.trim() === '';
}

/**
 * Only the fields that differ from `accommodation`, or null when nothing
 * does. Takes raw form values (it trims them itself), so it can also decide
 * live whether there is anything to save.
 */
export function toUpdateAccommodationRequest(
  accommodation: Accommodation,
  values: AccommodationFormValues,
): UpdateAccommodationRequest | null {
  const request: UpdateAccommodationRequest = {};

  const name = values.name.trim();
  const address = values.address.trim();
  const timeZone = values.timeZone.trim();

  if (name !== accommodation.name) request.name = name;
  // Cleared addresses are left out; see isAddressCleared.
  if (address && address !== accommodation.address) request.address = address;
  if (timeZone !== accommodation.timeZone) request.timeZone = timeZone;

  // The DTO takes the whole config or none. Turning it off is not supported,
  // so the edit form only offers the toggle while none is saved.
  if (values.ubyportEnabled) {
    const ubyport: UbyportConfig = {
      accommodationId: values.ubyport.accommodationId.trim(),
      accommodationCode: values.ubyport.accommodationCode.trim(),
      email: values.ubyport.email.trim(),
    };
    const saved = accommodation.ubyportConfig;

    if (
      !saved ||
      saved.accommodationId !== ubyport.accommodationId ||
      saved.accommodationCode !== ubyport.accommodationCode ||
      saved.email !== ubyport.email
    ) {
      request.ubyportConfig = ubyport;
    }
  }

  return Object.keys(request).length > 0 ? request : null;
}
