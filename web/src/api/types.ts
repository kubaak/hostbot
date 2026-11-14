/**
 * Hand-written API contracts, mirroring the backend DTOs. Replace with types
 * generated from OpenAPI once the Phase 1 schema gaps in docs/spa-ui-plan.md
 * are fixed. Don't import backend DTO classes into the browser bundle.
 */

/** ISO 8601 timestamp, such as `2026-07-15T12:00:00.000Z`. */
export type IsoDateTime = string;

/** Calendar date without a time zone, `YYYY-MM-DD`. Never parse as an instant. */
export type DateOnly = string;

export interface Host {
  id: string;
  email: string;
  displayName?: string;
  isActive: boolean;
  createdAt: IsoDateTime;
}

export interface SignInRequest {
  email: string;
  password: string;
}

export interface SignInResponse {
  host: Host;
}

export interface SignUpRequest {
  email: string;
  password: string;
  displayName?: string;
}

export interface UbyportConfig {
  accommodationId: string;
  accommodationCode: string;
  email: string;
}

export interface Accommodation {
  id: string;
  name: string;
  address?: string;
  timeZone: string;
  isActive: boolean;
  ubyportConfig?: UbyportConfig;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface CreateAccommodationRequest {
  name: string;
  address?: string;
  timeZone: string;
  ubyportConfig?: UbyportConfig;
}

export type BookingStatus = 'open' | 'completed' | 'cancelled';

export interface Booking {
  id: string;
  accommodationId: string;
  /** Snapshot taken when the booking was created. */
  accommodationName: string;
  externalReference?: string;
  checkIn: DateOnly;
  checkOut: DateOnly;
  status: BookingStatus;
  guestCount: number;
  createdAt: IsoDateTime;
}

export type GuestRegistrationStatus = 'pending' | 'submitted';

export interface GuestDetails {
  surname: string;
  givenNames: string;
  dateOfBirth: DateOnly;
  citizenshipCode: string;
  purposeCode: string;
  documentNumber?: string;
  visaNumber?: string;
  permanentHomeAddress?: string;
  hasPermanentResidenceInCzechRepublic: boolean;
  isBusinessStay: boolean;
}

export interface GuestRegistration {
  id: string;
  status: GuestRegistrationStatus;
  details?: GuestDetails;
  submittedAt?: IsoDateTime;
  /** Omitted by the API for slots that were never submitted. */
  updatedAt?: IsoDateTime;
}

export interface GuestInput extends GuestDetails {
  documentNumber: string;
  permanentHomeAddress: string;
}

/**
 * Guest save with its write precondition: the `updatedAt` the draft was based
 * on, or null if the slot was never saved. A mismatch is rejected with a 409.
 */
export interface GuestSaveBody extends GuestInput {
  expectedUpdatedAt: IsoDateTime | null;
}

export interface PublicGuestRegistration {
  guestId: string;
  accommodationName: string;
  bookingCheckIn: DateOnly;
  bookingCheckOut: DateOnly;
  status: GuestRegistrationStatus;
  details?: GuestDetails;
  submittedAt?: IsoDateTime;
  /** Sent back as `expectedUpdatedAt` on the next save. */
  updatedAt?: IsoDateTime;
}

export interface BookingDetail extends Booking {
  submittedGuestCount: number;
  guestRegistrations: GuestRegistration[];
}

export interface CreateBookingRequest {
  checkIn: DateOnly;
  checkOut: DateOnly;
  guestCount: number;
  externalReference?: string;
}

/** The coordinator token is returned only once, at creation. */
export interface CreateBookingResponse extends Booking {
  coordinatorToken: string;
}

/**
 * Every field is optional, but the API rejects an empty update. Both dates
 * must be sent together, and `guestRegistrationIds` (the slots to keep) is
 * required exactly when `guestCount` decreases.
 */
export interface UpdateBookingRequest {
  checkIn?: DateOnly;
  checkOut?: DateOnly;
  externalReference?: string;
  guestCount?: number;
  guestRegistrationIds?: string[];
}

export interface CoordinatorTokenResponse {
  coordinatorToken: string;
}

export interface CoordinatorSession {
  bookingId: string;
}

/** Coordinators never receive guest personal data, only slot state. */
export interface CoordinatorGuestSlot {
  id: string;
  status: GuestRegistrationStatus;
  hasActiveLink: boolean;
}

export interface CoordinatorBooking {
  bookingId: string;
  accommodationName: string;
  checkIn: DateOnly;
  checkOut: DateOnly;
  guestCount: number;
  submittedGuestCount: number;
  guestRegistrations: CoordinatorGuestSlot[];
}

export interface GuestTokenResponse {
  guestToken: string;
}

export interface RevokeAccessResponse {
  revoked: boolean;
}
