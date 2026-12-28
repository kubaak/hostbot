import { Injectable } from '@nestjs/common';
import { BookingRepository } from '../repositories/booking.repository';
import { BookingMapper } from '../mappers/booking.mapper';
import { BookingAccessService } from './booking-access.service';
import { GuestSlotService } from './guest-slot.service';
import {
  bookingFullConflict,
  duplicateDocumentConflict,
  registrationConflict,
  registrationNotFound,
} from './registration-errors';
import { GuestRegistrationNotifier } from '../../notifications/guest-registration-notifier';
import { NewGuestSubmissionDto } from '../dto/guest.dto';
import {
  GuestBookingContextResponseDto,
  GuestSubmissionResponseDto,
} from '../dto/guest-response.dto';

/**
 * How often a guest's submission retries when another submission took the
 * pending registration it picked. Each retry picks the next pending one.
 */
const MAX_SUBMISSION_ATTEMPTS = 5;

/**
 * Application service for public guest registration operations.
 *
 * A booking has one guest link, shared by all its guests. Each submission
 * through it fills the next pending registration. Submissions are
 * write-once for the guest: nothing a guest submitted is ever read back
 * through the link. See ADR 0002.
 */
@Injectable()
export class GuestRegistrationService {
  constructor(
    private readonly repository: BookingRepository,
    private readonly mapper: BookingMapper,
    private readonly accessService: BookingAccessService,
    private readonly guestSlotService: GuestSlotService,
    private readonly notifier: GuestRegistrationNotifier,
  ) {}

  /**
   * Validates the guest link during public session exchange. Returns the
   * booking it belongs to and the expiry for the guest link cookie.
   */
  async validateGuestLink(
    guestLinkToken: string,
  ): Promise<{ bookingId: string; expiresAt: Date }> {
    const booking = await this.repository.findByGuestLinkToken(
      this.accessService.hashToken(guestLinkToken),
      new Date(),
    );

    if (!booking?.guestLinkAccess) {
      throw registrationNotFound();
    }

    return {
      bookingId: booking._id.toString(),
      expiresAt: booking.guestLinkAccess.expiresAt,
    };
  }

  /** What the guest link shows: the booking basics and whether it is full. */
  async getBookingContext(
    guestLinkToken: string,
  ): Promise<GuestBookingContextResponseDto> {
    const booking = await this.repository.findByGuestLinkToken(
      this.accessService.hashToken(guestLinkToken),
      new Date(),
    );

    if (!booking) {
      throw registrationNotFound();
    }

    return this.mapper.toGuestBookingContextResponse(
      booking,
      this.guestSlotService.findNextPendingSlot(booking) !== undefined,
    );
  }

  /**
   * A guest's submission: fills the next pending registration. The
   * repository repeats every guest link condition in the atomic write.
   * With none pending the booking is full (a 409 the guest can act on,
   * since access itself is valid); a document already in the booking is a
   * 409 too, which also catches a retry of a submission that went through.
   */
  async submitRegistration(
    guestLinkToken: string,
    dto: NewGuestSubmissionDto,
  ): Promise<GuestSubmissionResponseDto> {
    const guestLinkTokenHash = this.accessService.hashToken(guestLinkToken);
    const details = this.guestSlotService.createGuestDetails(dto);

    for (let failedWrites = 0; ; failedWrites += 1) {
      // Read access first on every pass, including after a failed write:
      // lost access must stay the uniform 404 rather than a 409 that tells
      // the guest the document is registered or the race went on too long.
      const booking = await this.repository.findByGuestLinkToken(
        guestLinkTokenHash,
        new Date(),
      );

      if (!booking) {
        throw registrationNotFound();
      }

      if (
        failedWrites > 0 &&
        details.documentKey !== undefined &&
        (await this.repository.hasDuplicateDocument(
          booking._id,
          details.documentKey,
        ))
      ) {
        throw duplicateDocumentConflict();
      }

      if (failedWrites >= MAX_SUBMISSION_ATTEMPTS) {
        throw registrationConflict();
      }

      const slot = this.guestSlotService.findNextPendingSlot(booking);

      if (!slot) {
        throw bookingFullConflict();
      }

      const result = await this.repository.submitGuestRegistration(
        guestLinkTokenHash,
        slot._id,
        details,
        new Date(),
      );

      if (result) {
        // Best-effort and not awaited: the guest's response never waits for
        // or fails because of the email. The notifier handles its own errors.
        void this.notifier.notify({
          booking: result.booking,
          guestId: slot._id,
          outcome: result.outcome,
          writer: 'guest',
        });

        return { bookingId: booking._id.toString() };
      }

      // Another submission took this registration, the document is already
      // registered, or access just ended: the next pass tells which.
    }
  }
}
