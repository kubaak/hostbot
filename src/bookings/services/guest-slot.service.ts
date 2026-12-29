import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Types } from 'mongoose';
import { GuestRegistrationStatus } from '../schemas/booking.schema';
import type {
  BookingDocument,
  GuestDetails,
  GuestRegistration,
  NewLeadGuest,
  RegistrationDetails,
} from '../schemas/booking.schema';
import { RegistrationAuthor } from '../schemas/registration-author.enum';
import { GuestDto, NewGuestSubmissionDto } from '../dto/guest.dto';
import { LeadGuestDto } from '../dto/lead-guest.dto';
import { toDocumentKey } from './document-key';
import {
  bookingFullConflict,
  duplicateDocumentConflict,
  registrationConflict,
} from './registration-errors';

/** The lead guest is one of the booking's guests, outside the list. */
const LEAD_GUEST_COUNT = 1;

/**
 * Owns in-memory mutations of the booking's guest registrations.
 *
 * Extra guest registrations exist only once submitted: they are added up
 * to the guest count, corrected, and released (removed). See ADR 0004.
 *
 * This service does not query MongoDB and does not authorize actors.
 */
@Injectable()
export class GuestSlotService {
  /** A pending lead guest with the name entered when creating the booking. */
  createLeadGuest(dto: LeadGuestDto): NewLeadGuest {
    return {
      firstName: dto.firstName,
      lastName: dto.lastName,
      status: GuestRegistrationStatus.Pending,
    };
  }

  /** How many extra guest registrations the booking can hold. */
  maxGuestRegistrations(booking: Pick<BookingDocument, 'guestCount'>): number {
    return booking.guestCount - LEAD_GUEST_COUNT;
  }

  /** Whether another extra guest registration can be added. */
  hasPlaceForGuest(
    booking: Pick<BookingDocument, 'guestCount' | 'guestRegistrations'>,
  ): boolean {
    return (
      booking.guestRegistrations.length < this.maxGuestRegistrations(booking)
    );
  }

  /**
   * Applies an optional guest-count update. The count includes the lead
   * guest, and can't drop below the registrations already added: the host
   * releases registrations first, so details are only ever discarded by
   * that explicit action.
   */
  applyGuestCountUpdate(
    booking: BookingDocument,
    guestCount: number | undefined,
  ): void {
    if (guestCount === undefined || guestCount === booking.guestCount) {
      return;
    }

    const minimum = booking.guestRegistrations.length + LEAD_GUEST_COUNT;

    if (guestCount < minimum) {
      throw new ConflictException(
        `guestCount can't be lower than the ${minimum} guests already registered, the lead guest included. Release registrations first.`,
      );
    }

    booking.guestCount = guestCount;
  }

  findRegistration(
    booking: BookingDocument,
    guestId: string | Types.ObjectId,
  ): GuestRegistration {
    const guestObjectId =
      typeof guestId === 'string' ? this.toObjectId(guestId) : guestId;

    const registration = booking.guestRegistrations.find((candidate) =>
      candidate._id.equals(guestObjectId),
    );

    if (!registration) {
      throw new NotFoundException('Guest registration not found');
    }

    return registration;
  }

  /**
   * Rejects details whose document another registration of the booking,
   * the lead guest's included, already holds. `registrationId` is the one
   * being corrected, if any. Public writes repeat this condition in their
   * atomic update; host writes rely on it plus optimistic concurrency.
   */
  assertUniqueDocument(
    booking: BookingDocument,
    registrationId: Types.ObjectId | undefined,
    details: RegistrationDetails,
  ): void {
    const isOther = (id: Types.ObjectId): boolean =>
      registrationId === undefined || !id.equals(registrationId);

    const lead = booking.leadGuest;
    const duplicate =
      (isOther(lead._id) &&
        lead.details?.documentKey === details.documentKey) ||
      booking.guestRegistrations.some(
        (other) =>
          isOther(other._id) &&
          other.details.documentKey === details.documentKey,
      );

    if (duplicate) {
      throw duplicateDocumentConflict();
    }
  }

  /**
   * Checks the optional `expectedUpdatedAt` precondition and returns it parsed
   * for the atomic write. `undefined` skips the check; `null` expects a lead
   * guest that was never saved, so it never matches an extra guest's
   * registration. A draft based on another save gets a 409, so it cannot
   * silently overwrite the newer details.
   */
  assertExpectedUpdatedAt(
    registration: { updatedAt?: Date },
    expectedUpdatedAt: string | null | undefined,
  ): Date | null | undefined {
    if (expectedUpdatedAt === undefined) return undefined;

    const expected =
      expectedUpdatedAt === null ? null : new Date(expectedUpdatedAt);
    const matches =
      expected === null
        ? registration.updatedAt === undefined
        : registration.updatedAt?.getTime() === expected.getTime();

    if (!matches) {
      throw registrationConflict();
    }

    return expected;
  }

  /**
   * Adds a registration with the host's details: a submission, authored by
   * the host. Refused when the booking is full or the document is already
   * registered.
   */
  addHostGuestRegistration(
    booking: BookingDocument,
    dto: NewGuestSubmissionDto,
    now: Date,
  ): GuestRegistration {
    if (!this.hasPlaceForGuest(booking)) {
      throw bookingFullConflict();
    }

    const details = this.createGuestDetails(dto);

    this.assertUniqueDocument(booking, undefined, details);

    const guestId = new Types.ObjectId();

    booking.guestRegistrations.push({
      _id: guestId,
      details,
      author: RegistrationAuthor.Host,
      submittedAt: now,
      updatedAt: now,
    });

    return this.findRegistration(booking, guestId);
  }

  /**
   * Applies a host's correction. The author stays, so guest-written details
   * stay hidden from the coordinator.
   */
  correctHostGuestDetails(
    booking: BookingDocument,
    registration: GuestRegistration,
    dto: GuestDto,
    now: Date,
  ): void {
    const details = this.createGuestDetails(dto);

    this.assertUniqueDocument(booking, registration._id, details);

    registration.details = details;
    registration.updatedAt = now;
  }

  /** Removes a registration, discarding its details, and frees its place. */
  releaseRegistration(
    booking: BookingDocument,
    registration: GuestRegistration,
  ): void {
    booking.set(
      'guestRegistrations',
      booking.guestRegistrations.filter(
        (candidate) => !candidate._id.equals(registration._id),
      ),
    );
  }

  /**
   * Applies a host's details to the lead guest. The written surname and
   * given names rename the lead guest; the rest become its details. Filling
   * a pending one submits it, authored by the host; a correction keeps the
   * author.
   */
  applyHostLeadGuestDetails(
    booking: BookingDocument,
    dto: GuestDto,
    now: Date,
  ): void {
    const lead = booking.leadGuest;
    const details = this.createRegistrationDetails(dto);

    this.assertUniqueDocument(booking, lead._id, details);

    lead.firstName = dto.givenNames;
    lead.lastName = dto.surname;
    lead.details = details;
    lead.updatedAt = now;

    if (lead.status === GuestRegistrationStatus.Pending) {
      lead.status = GuestRegistrationStatus.Submitted;
      lead.author = RegistrationAuthor.Host;
      lead.submittedAt = now;
    }
  }

  createGuestDetails(dto: NewGuestSubmissionDto): GuestDetails {
    return {
      surname: dto.surname,
      givenNames: dto.givenNames,
      ...this.createRegistrationDetails(dto),
    };
  }

  /** The details apart from the name, as the lead guest stores them. */
  createRegistrationDetails(dto: NewGuestSubmissionDto): RegistrationDetails {
    const details: RegistrationDetails = {
      dateOfBirth: dto.dateOfBirth,
      citizenshipCode: dto.citizenshipCode,
      documentNumber: dto.documentNumber,
      permanentHomeAddress: dto.permanentHomeAddress,
      hasPermanentResidenceInCzechRepublic:
        dto.hasPermanentResidenceInCzechRepublic,
      documentKey: toDocumentKey(dto.citizenshipCode, dto.documentNumber),
    };

    // Purpose of stay and visa only apply without Czech permanent residence.
    // Details are replaced as a whole, so leaving them out clears old values.
    if (!dto.hasPermanentResidenceInCzechRepublic) {
      details.purposeCode = dto.purposeCode;

      if (dto.visaNumber !== undefined) {
        details.visaNumber = dto.visaNumber;
      }
    }

    return details;
  }

  private toObjectId(guestId: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(guestId)) {
      throw new BadRequestException('Invalid guestId format');
    }

    return new Types.ObjectId(guestId);
  }
}
