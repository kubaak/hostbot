import type {
  BookingDocument,
  GuestDetails,
  GuestRegistration,
  LeadGuest,
  RegistrationDetails,
} from '../schemas/booking.schema';
import { GuestRegistrationStatus } from '../schemas/booking.schema';
import {
  BookingDetailResponseDto,
  BookingResponseDto,
  CreateBookingResponseDto,
} from '../dto/booking-response.dto';
import {
  LeadGuestResponseDto,
  LeadGuestSummaryResponseDto,
} from '../dto/lead-guest.dto';
import {
  CoordinatorBookingResponseDto,
  CoordinatorGuestSlotResponseDto,
} from '../dto/coordinator.dto';
import {
  GuestBookingContextResponseDto,
  GuestDetailsResponseDto,
  GuestRegistrationResponseDto,
  NewGuestAvailability,
} from '../dto/guest-response.dto';
import { effectiveAuthor } from '../services/registration-visibility';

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
      leadGuest: new LeadGuestSummaryResponseDto(booking.leadGuest),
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
  toBookingDetailResponse(
    booking: BookingDocument,
    now: Date = new Date(),
  ): BookingDetailResponseDto {
    return Object.assign(new BookingDetailResponseDto(), {
      id: booking._id.toString(),
      accommodationId: booking.accommodationId.toString(),
      accommodationName: booking.accommodationName,
      externalReference: booking.externalReference,
      leadGuest: this.toLeadGuestResponse(booking.leadGuest),
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      status: booking.status,
      guestCount: booking.guestCount,
      submittedGuestCount: this.submittedGuestCount(booking),
      hasActiveGuestLink: this.hasActiveGuestLink(booking, now),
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
      leadGuest: new LeadGuestSummaryResponseDto(booking.leadGuest),
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      status: booking.status,
      guestCount: booking.guestCount,
      coordinatorToken: rawCoordinatorToken,
      createdAt: booking.createdAt.toISOString(),
    });
  }

  /**
   * Map a booking document to a coordinator response. Of the details, only
   * the guest's name is included, whoever wrote them.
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
          surname: slot.details?.surname,
          givenNames: slot.details?.givenNames,
          author: effectiveAuthor(slot),
          updatedAt: slot.updatedAt?.toISOString(),
        }),
    );

    return Object.assign(new CoordinatorBookingResponseDto(), {
      bookingId: booking._id.toString(),
      accommodationName: booking.accommodationName,
      leadGuest: new LeadGuestSummaryResponseDto(booking.leadGuest),
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      guestCount: booking.guestCount,
      submittedGuestCount: this.submittedGuestCount(booking),
      hasActiveGuestLink: this.hasActiveGuestLink(booking, now),
      guestRegistrations,
    });
  }

  /**
   * Map a guest registration to a response with full details: for the
   * host, and for a coordinator allowed to see them.
   */
  toGuestRegistrationResponse(
    slot: Pick<
      GuestRegistration,
      '_id' | 'status' | 'details' | 'author' | 'submittedAt' | 'updatedAt'
    >,
  ): GuestRegistrationResponseDto {
    const response = Object.assign(new GuestRegistrationResponseDto(), {
      id: slot._id.toString(),
      status: slot.status,
    });

    const author = effectiveAuthor(slot);

    if (author !== undefined) {
      response.author = author;
    }

    if (slot.details) {
      response.details = this.toGuestDetailsResponse(
        slot.details,
        slot.details,
      );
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
   * Map the lead guest's registration, for the host and the coordinator.
   * Its details repeat its name, so they read like any guest's.
   */
  toLeadGuestResponse(lead: LeadGuest): LeadGuestResponseDto {
    return new LeadGuestResponseDto(
      lead,
      lead.details
        ? this.toGuestDetailsResponse(lead.details, {
            surname: lead.lastName,
            givenNames: lead.firstName,
          })
        : undefined,
    );
  }

  /** Map what the guest link shows: the booking basics, no registration. */
  toGuestBookingContextResponse(
    booking: Pick<
      BookingDocument,
      '_id' | 'accommodationName' | 'checkIn' | 'checkOut'
    >,
    hasPendingRegistration: boolean,
  ): GuestBookingContextResponseDto {
    return Object.assign(new GuestBookingContextResponseDto(), {
      bookingId: booking._id.toString(),
      accommodationName: booking.accommodationName,
      checkIn: booking.checkIn,
      checkOut: booking.checkOut,
      newGuests: hasPendingRegistration
        ? NewGuestAvailability.Available
        : NewGuestAvailability.Full,
    });
  }

  /**
   * Map guest details to a response DTO.
   */
  toGuestDetailsResponse(
    details: RegistrationDetails,
    name: Pick<GuestDetails, 'surname' | 'givenNames'>,
  ): GuestDetailsResponseDto {
    return Object.assign(new GuestDetailsResponseDto(), {
      surname: name.surname,
      givenNames: name.givenNames,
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

  /** The lead guest and the extra guests whose registration is submitted. */
  private submittedGuestCount(
    booking: Pick<BookingDocument, 'leadGuest' | 'guestRegistrations'>,
  ): number {
    return [booking.leadGuest, ...booking.guestRegistrations].filter(
      (registration) =>
        registration.status === GuestRegistrationStatus.Submitted,
    ).length;
  }

  private hasActiveGuestLink(booking: BookingDocument, now: Date): boolean {
    const access = booking.guestLinkAccess;

    return (
      access !== undefined &&
      access.revokedAt === undefined &&
      access.expiresAt > now
    );
  }
}
