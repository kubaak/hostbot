import type {
  BookingDocument,
  GuestDetails,
  GuestRegistration,
} from '../schemas/booking.schema';
import { GuestRegistrationStatus } from '../schemas/booking.schema';
import {
  BookingDetailResponseDto,
  BookingResponseDto,
  CreateBookingResponseDto,
} from '../dto/booking-response.dto';
import {
  CoordinatorBookingResponseDto,
  CoordinatorGuestSlotResponseDto,
} from '../dto/coordinator.dto';
import {
  GuestDetailsResponseDto,
  GuestRegistrationResponseDto,
  PublicGuestRegistrationResponseDto,
} from '../dto/guest-response.dto';
import {
  effectiveAuthor,
  hidesDetailsFromGuestLink,
} from '../services/registration-visibility';

/**
 * Stateless mapper for constructing response DTOs from booking domain objects.
 * Keeps DTO construction separate from orchestration logic.
 */
export class BookingMapper {
  /**
   * Map a booking document to a list response.
   */
  toBookingResponse(booking: BookingDocument): BookingResponseDto {
    return Object.assign(new BookingResponseDto(), {
      id: booking._id.toString(),
      accommodationId: booking.accommodationId.toString(),
      accommodationName: booking.accommodationName,
      externalReference: booking.externalReference,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      status: booking.status,
      guestCount: booking.guestCount,
      createdAt: booking.createdAt.toISOString(),
    });
  }

  /**
   * Map a booking document to a detail response including guest registrations.
   */
  toBookingDetailResponse(booking: BookingDocument): BookingDetailResponseDto {
    return Object.assign(new BookingDetailResponseDto(), {
      id: booking._id.toString(),
      accommodationId: booking.accommodationId.toString(),
      accommodationName: booking.accommodationName,
      externalReference: booking.externalReference,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      status: booking.status,
      guestCount: booking.guestCount,
      submittedGuestCount: booking.guestRegistrations.filter(
        (guest) => guest.status === GuestRegistrationStatus.Submitted,
      ).length,
      guestRegistrations: booking.guestRegistrations.map((slot) =>
        this.toGuestRegistrationResponse(slot),
      ),
      createdAt: booking.createdAt.toISOString(),
    });
  }

  /**
   * Map a booking document to a creation response.
   * The raw coordinator token is passed explicitly since it is a one-time credential.
   */
  toCreateBookingResponse(
    booking: BookingDocument,
    rawCoordinatorToken: string,
  ): CreateBookingResponseDto {
    return Object.assign(new CreateBookingResponseDto(), {
      id: booking._id.toString(),
      accommodationId: booking.accommodationId.toString(),
      accommodationName: booking.accommodationName,
      externalReference: booking.externalReference,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      status: booking.status,
      guestCount: booking.guestCount,
      coordinatorToken: rawCoordinatorToken,
      createdAt: booking.createdAt.toISOString(),
    });
  }

  /**
   * Map a booking document to a coordinator response.
   * Does not expose guest PII.
   */
  toCoordinatorBookingResponse(
    booking: BookingDocument,
    now: Date,
  ): CoordinatorBookingResponseDto {
    const guestRegistrations = booking.guestRegistrations.map(
      (slot): CoordinatorGuestSlotResponseDto =>
        Object.assign(new CoordinatorGuestSlotResponseDto(), {
          id: slot._id.toString(),
          status: slot.status,
          hasActiveLink: this.hasActiveGuestAccess(slot, now),
          author: effectiveAuthor(slot),
          updatedAt: slot.updatedAt?.toISOString(),
        }),
    );

    return Object.assign(new CoordinatorBookingResponseDto(), {
      bookingId: booking._id.toString(),
      accommodationName: booking.accommodationName,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      guestCount: booking.guestCount,
      submittedGuestCount: booking.guestRegistrations.filter(
        (slot) => slot.status === GuestRegistrationStatus.Submitted,
      ).length,
      guestRegistrations,
    });
  }

  /**
   * Map a guest registration to a response with full details, for the host
   * and for a coordinator allowed to see them.
   *
   * With `throughGuestLink`, details the guest link may not show are left
   * out and `detailsHidden` says so.
   */
  toGuestRegistrationResponse(
    slot: GuestRegistration,
    { throughGuestLink = false }: { throughGuestLink?: boolean } = {},
  ): GuestRegistrationResponseDto {
    const response = Object.assign(new GuestRegistrationResponseDto(), {
      id: slot._id.toString(),
      status: slot.status,
    });

    const author = effectiveAuthor(slot);

    if (author !== undefined) {
      response.author = author;
    }

    const detailsHidden = throughGuestLink && hidesDetailsFromGuestLink(slot);

    if (throughGuestLink) {
      response.detailsHidden = detailsHidden;
    }

    if (slot.details && !detailsHidden) {
      response.details = this.toGuestDetailsResponse(slot.details);
    }

    if (slot.submittedAt) {
      response.submittedAt = slot.submittedAt.toISOString();
    }

    if (slot.updatedAt) {
      response.updatedAt = slot.updatedAt.toISOString();
    }

    return response;
  }

  /**
   * Map a guest registration to a public response for guest access.
   * Does not expose guest PII until status is Submitted, nor guest-written
   * details through any guest link (the coordinator may hold its token).
   */
  toPublicGuestRegistrationResponse(
    booking: BookingDocument,
    slot: GuestRegistration,
  ): PublicGuestRegistrationResponseDto {
    const detailsHidden =
      slot.status === GuestRegistrationStatus.Submitted &&
      hidesDetailsFromGuestLink(slot);

    const response = Object.assign(new PublicGuestRegistrationResponseDto(), {
      guestId: slot._id.toString(),
      accommodationName: booking.accommodationName,
      bookingCheckIn: booking.checkIn,
      bookingCheckOut: booking.checkOut,
      status: slot.status,
      detailsHidden,
    });

    if (
      slot.details &&
      slot.status === GuestRegistrationStatus.Submitted &&
      !detailsHidden
    ) {
      response.details = this.toGuestDetailsResponse(slot.details);
    }

    if (slot.submittedAt) {
      response.submittedAt = slot.submittedAt.toISOString();
    }

    if (slot.updatedAt) {
      response.updatedAt = slot.updatedAt.toISOString();
    }

    return response;
  }

  /**
   * Map guest details to a response DTO.
   */
  toGuestDetailsResponse(details: GuestDetails): GuestDetailsResponseDto {
    return Object.assign(new GuestDetailsResponseDto(), {
      surname: details.surname,
      givenNames: details.givenNames,
      dateOfBirth: details.dateOfBirth,
      citizenshipCode: details.citizenshipCode,
      purposeCode: details.purposeCode,
      documentNumber: details.documentNumber,
      visaNumber: details.visaNumber,
      permanentHomeAddress: details.permanentHomeAddress,
      hasPermanentResidenceInCzechRepublic:
        details.hasPermanentResidenceInCzechRepublic,
    });
  }

  private hasActiveGuestAccess(slot: GuestRegistration, now: Date): boolean {
    return (
      slot.access !== undefined &&
      slot.access.revokedAt === undefined &&
      slot.access.expiresAt > now
    );
  }
}
