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
  NewGuestRegistration,
} from '../schemas/booking.schema';
import { GuestDto } from '../dto/guest.dto';
import { authorAfterHostWrite } from './registration-visibility';

export interface GuestCountUpdate {
  guestCount?: number;
  guestRegistrationIds?: string[];
}

/**
 * Owns in-memory mutations of embedded guest registration slots.
 *
 * This service does not query MongoDB and does not authorize actors.
 */
@Injectable()
export class GuestSlotService {
  createPendingSlots(count: number): NewGuestRegistration[] {
    return Array.from(
      {
        length: count,
      },
      (): NewGuestRegistration => ({
        status: GuestRegistrationStatus.Pending,
      }),
    );
  }

  /**
   * Applies an optional guest-count update to the booking aggregate.
   *
   * Increasing the count appends pending slots.
   * Reducing the count requires the IDs of all slots that should remain.
   */
  applyGuestCountUpdate(
    booking: BookingDocument,
    update: GuestCountUpdate,
  ): void {
    const { guestCount, guestRegistrationIds } = update;

    if (guestCount === undefined && guestRegistrationIds === undefined) {
      return;
    }

    if (guestRegistrationIds !== undefined) {
      this.reduceGuestSlots(booking, guestCount, guestRegistrationIds);

      return;
    }

    if (guestCount === undefined) {
      return;
    }

    this.increaseGuestSlots(booking, guestCount);
  }

  findSlot(
    booking: BookingDocument,
    guestId: string | Types.ObjectId,
  ): GuestRegistration {
    const guestObjectId =
      typeof guestId === 'string' ? this.toObjectId(guestId) : guestId;

    const slot = booking.guestRegistrations.find((guestRegistration) =>
      guestRegistration._id.equals(guestObjectId),
    );

    if (!slot) {
      throw new NotFoundException('Guest registration not found');
    }

    return slot;
  }

  findSlotByTokenHash(
    booking: BookingDocument,
    tokenHash: string,
  ): GuestRegistration | undefined {
    return booking.guestRegistrations.find(
      (guestRegistration) => guestRegistration.access?.tokenHash === tokenHash,
    );
  }

  /**
   * Checks the optional `expectedUpdatedAt` precondition and returns it parsed
   * for the atomic write. `undefined` skips the check; `null` expects a slot
   * that was never saved. A draft based on another save gets a 409, so it
   * cannot silently overwrite the newer details.
   */
  assertExpectedUpdatedAt(
    slot: GuestRegistration,
    expectedUpdatedAt: string | null | undefined,
  ): Date | null | undefined {
    if (expectedUpdatedAt === undefined) return undefined;

    const expected =
      expectedUpdatedAt === null ? null : new Date(expectedUpdatedAt);
    const matches =
      expected === null
        ? slot.updatedAt === undefined
        : slot.updatedAt?.getTime() === expected.getTime();

    if (!matches) {
      throw this.registrationConflict();
    }

    return expected;
  }

  registrationConflict(): ConflictException {
    return new ConflictException(
      'Guest registration was modified by another request. Reload it and try again.',
    );
  }

  /**
   * Applies a host's guest details and performs the initial submission
   * transition.
   *
   * Later edits preserve the original submittedAt value. A host write sets
   * the author only when it fills a pending registration; a correction keeps
   * the existing author, so guest-written details stay hidden from the
   * coordinator.
   */
  applyHostGuestDetails(
    slot: GuestRegistration,
    dto: GuestDto,
    now: Date,
  ): void {
    const author = authorAfterHostWrite(slot);

    if (author !== undefined) {
      slot.author = author;
    }

    slot.details = this.createGuestDetails(dto);
    slot.updatedAt = now;

    if (slot.status === GuestRegistrationStatus.Pending) {
      slot.status = GuestRegistrationStatus.Submitted;

      slot.submittedAt = now;
    }
  }

  createGuestDetails(dto: GuestDto): GuestDetails {
    const details: GuestDetails = {
      surname: dto.surname,
      givenNames: dto.givenNames,
      dateOfBirth: dto.dateOfBirth,
      citizenshipCode: dto.citizenshipCode,
      documentNumber: dto.documentNumber,
      permanentHomeAddress: dto.permanentHomeAddress,
      hasPermanentResidenceInCzechRepublic:
        dto.hasPermanentResidenceInCzechRepublic,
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

  private increaseGuestSlots(booking: BookingDocument, newCount: number): void {
    const currentCount = booking.guestRegistrations.length;

    if (newCount < currentCount) {
      throw new BadRequestException(
        'guestRegistrationIds are required when reducing guestCount',
      );
    }

    if (newCount === currentCount) {
      return;
    }

    const newSlots = this.createPendingSlots(newCount - currentCount);

    booking.set('guestRegistrations', [
      ...booking.guestRegistrations,
      ...newSlots,
    ]);

    booking.guestCount = newCount;
  }

  private reduceGuestSlots(
    booking: BookingDocument,
    newCount: number | undefined,
    desiredIds: string[],
  ): void {
    if (newCount === undefined) {
      throw new BadRequestException(
        'guestCount is required with guestRegistrationIds',
      );
    }

    const currentCount = booking.guestRegistrations.length;

    if (newCount >= currentCount) {
      throw new BadRequestException(
        'guestRegistrationIds may only be used when reducing guestCount',
      );
    }

    if (newCount !== desiredIds.length) {
      throw new BadRequestException(
        'guestCount must equal guestRegistrationIds length',
      );
    }

    const desiredIdSet = new Set(desiredIds);

    if (desiredIdSet.size !== desiredIds.length) {
      throw new BadRequestException('guestRegistrationIds must be unique');
    }

    const existingIdSet = new Set(
      booking.guestRegistrations.map((slot) => slot._id.toString()),
    );

    const containsUnknownId = desiredIds.some((id) => !existingIdSet.has(id));

    if (containsUnknownId) {
      throw new BadRequestException(
        'One or more guest registration IDs do not belong to this booking',
      );
    }

    const remainingSlots = booking.guestRegistrations.filter((slot) =>
      desiredIdSet.has(slot._id.toString()),
    );

    /*
     * This should already equal newCount after uniqueness and membership
     * validation, but retaining the check protects the aggregate invariant.
     */
    if (remainingSlots.length !== newCount) {
      throw new BadRequestException(
        'Unable to resolve the requested guest registrations',
      );
    }

    booking.set('guestRegistrations', remainingSlots);

    booking.guestCount = newCount;
  }

  private toObjectId(guestId: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(guestId)) {
      throw new BadRequestException('Invalid guestId format');
    }

    return new Types.ObjectId(guestId);
  }
}
