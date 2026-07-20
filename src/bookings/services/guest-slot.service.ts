import {
  BadRequestException,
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
   * Applies guest details and performs the initial submission transition.
   *
   * Later edits preserve the original submittedAt value.
   */
  applyGuestDetails(slot: GuestRegistration, dto: GuestDto, now: Date): void {
    slot.details = this.createGuestDetails(dto);
    slot.updatedAt = now;

    if (slot.status === GuestRegistrationStatus.Pending) {
      slot.status = GuestRegistrationStatus.Submitted;

      slot.submittedAt = now;
    }
  }

  createGuestDetails(dto: GuestDto): GuestDetails {
    return {
      surname: dto.surname,
      givenNames: dto.givenNames,
      dateOfBirth: dto.dateOfBirth,
      citizenshipCode: dto.citizenshipCode,
      purposeCode: dto.purposeCode,
      documentNumber: dto.documentNumber,
      permanentHomeAddress: dto.permanentHomeAddress,
      hasPermanentResidenceInCzechRepublic:
        dto.hasPermanentResidenceInCzechRepublic,
      isBusinessStay: dto.isBusinessStay,
      ...(dto.visaNumber !== undefined
        ? {
            visaNumber: dto.visaNumber,
          }
        : {}),
    };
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
