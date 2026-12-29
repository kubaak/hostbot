/**
 * API contracts, aliased from the generated OpenAPI schema so feature code
 * keeps short names. After changing a backend DTO, run
 * `npm run contracts:generate` to refresh openapi.json and schema.gen.ts.
 * Don't import backend DTO classes into the browser bundle.
 */
import type { components } from './schema.gen';

type Schemas = components['schemas'];

/** ISO 8601 timestamp, such as `2026-07-15T12:00:00.000Z`. */
export type IsoDateTime = string;

/** Calendar date without a time zone, `YYYY-MM-DD`. Never parse as an instant. */
export type DateOnly = string;

export type Host = Schemas['HostResponseDto'];
export type SignInRequest = Schemas['SignInDto'];
export type SignInResponse = Schemas['SignInResponseDto'];
export type SignUpRequest = Schemas['SignUpDto'];

export type UbyportConfig = Schemas['UbyportConfigDto'];
export type Accommodation = Schemas['AccommodationResponseDto'];
export type CreateAccommodationRequest = Schemas['CreateAccommodationDto'];

/**
 * Only the fields sent change. Omitting a field keeps it, so an address or
 * UbyPort config can't be cleared.
 */
export type UpdateAccommodationRequest = Schemas['UpdateAccommodationDto'];

export type BookingStatus = Schemas['BookingStatus'];
export type Booking = Schemas['BookingResponseDto'];
/** The lead guest's registration, the coordinator themselves (ADR 0003). */
export type LeadGuest = Schemas['LeadGuestResponseDto'];
/** The lead guest without its details, as lists and the coordinator's booking show it. */
export type LeadGuestSummary = Schemas['LeadGuestSummaryResponseDto'];
export type BookingDetail = Schemas['BookingDetailResponseDto'];
export type CreateBookingRequest = Schemas['CreateBookingDto'];

/** The coordinator token is returned only once, at creation. */
export type CreateBookingResponse = Schemas['CreateBookingResponseDto'];

/**
 * Every field is optional, but the API rejects an empty update. Both dates
 * must be sent together. `guestCount` can't drop below the registrations
 * plus the lead guest (409): registrations are released first.
 */
export type UpdateBookingRequest = Schemas['UpdateBookingDto'];

/** Only the lead guest is ever pending. */
export type GuestRegistrationStatus = Schemas['GuestRegistrationStatus'];

/** ISO 3166-1 alpha-3 code; display names are in `src/locales`. */
export type CitizenshipCode = Schemas['CitizenshipCode'];

/** Two-digit purpose-of-stay code; labels are in `src/locales`. */
export type PurposeCode = Schemas['PurposeCode'];
export type GuestDetails = Schemas['GuestDetailsResponseDto'];

/** An extra guest's registration: it exists only once submitted (ADR 0004). */
export type GuestRegistration = Schemas['GuestRegistrationResponseDto'];

/** The guest form's fields, without the write precondition. */
export type GuestInput = Omit<Schemas['GuestDto'], 'expectedUpdatedAt'>;

/**
 * Guest save with its write precondition: the `updatedAt` the draft was based
 * on, or null for a lead guest that was never saved. A mismatch is rejected
 * with a 409. The API lets it be omitted, but the SPA always sends it on a
 * correction. Adding a registration sends a plain `GuestInput`.
 */
export interface GuestSaveBody extends GuestInput {
  expectedUpdatedAt: IsoDateTime | null;
}

/**
 * What the guest link shows: the booking basics and whether a guest can be
 * added now. Never a registration, not even one this browser submitted.
 */
export type GuestBookingContext = Schemas['GuestBookingContextResponseDto'];
/** A guest's submission went through; nothing of it comes back. */
export type GuestSubmission = Schemas['GuestSubmissionResponseDto'];
export type NewGuestAvailability = Schemas['NewGuestAvailability'];

export type GuestSession = Schemas['GuestSessionResponseDto'];
export type CoordinatorSession = Schemas['CoordinatorSessionResponseDto'];

/** Who entered a registration's current details. */
export type RegistrationAuthor = Schemas['RegistrationAuthor'];

/**
 * A registration's author and the guest's name only. Details the coordinator
 * may see (author coordinator or host) are read one registration at a time;
 * the rest of guest-written ones are never sent to the coordinator, which can
 * only replace or release them.
 */
export type CoordinatorGuestRegistration =
  Schemas['CoordinatorGuestRegistrationSummaryResponseDto'];

/**
 * A coordinator's save. `replaceGuestDetails` is required to write over
 * guest-written details, which are discarded unseen; without it that is a 409.
 */
export interface CoordinatorGuestSaveBody extends GuestSaveBody {
  replaceGuestDetails?: boolean;
}
export type CoordinatorBooking = Schemas['CoordinatorBookingResponseDto'];

export type CoordinatorTokenResponse =
  Schemas['RegenerateCoordinatorTokenResponseDto'];
/** The booking's one guest link, shared by all its guests; shown once. */
export type GuestLinkTokenResponse = Schemas['GuestLinkTokenResponseDto'];
export type RevokeAccessResponse = Schemas['RevokeAccessResponseDto'];
export type ReleaseRegistrationResponse =
  Schemas['ReleaseRegistrationResponseDto'];
