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
