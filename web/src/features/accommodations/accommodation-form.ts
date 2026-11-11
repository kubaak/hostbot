import { z } from 'zod';
import type { CreateAccommodationRequest } from '@/api/types';
import { isSupportedTimeZone } from '@/lib/time-zones';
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

export const accommodationFormSchema = z
  .object({
    name: requiredText(200),
    address: optionalText(500),
    timeZone: z
      .string()
      .trim()
      .refine(isSupportedTimeZone, strings.accommodations.form.timeZoneInvalid),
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

export type AccommodationFormValues = z.infer<typeof accommodationFormSchema>;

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
