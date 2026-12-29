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
 * Application service for public guest registration operations.
 *
 * A booking has one guest link, shared by all its guests. Each submission
 * through it adds a registration, up to the guest count. Submissions are
 * write-once for the guest: nothing a guest submitted is ever read back
 * through the link. See ADR 0002 and ADR 0004.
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
      this.guestSlotService.hasPlaceForGuest(booking),
    );
  }

  /**
   * A guest's submission: adds a registration. The repository repeats every
   * guest link condition, the free place and the document's uniqueness in
   * one atomic write. When it fails, one read tells why: lost access is the
   * uniform 404; a document already in the booking is a 409, which also
   * catches a retry of a submission that went through; a full booking is a
   * 409 the guest can act on, since access itself is valid.
   */
  async submitRegistration(
    guestLinkToken: string,
    dto: NewGuestSubmissionDto,
  ): Promise<GuestSubmissionResponseDto> {
    const guestLinkTokenHash = this.accessService.hashToken(guestLinkToken);
    const details = this.guestSlotService.createGuestDetails(dto);

    const added = await this.repository.addGuestRegistrationByGuest(
      guestLinkTokenHash,
      details,
      new Date(),
    );

    if (!added) {
      throw await this.explainFailedSubmission(
        guestLinkTokenHash,
        details.documentKey,
      );
    }

    // Best-effort and not awaited: the guest's response never waits for
    // or fails because of the email. The notifier handles its own errors.
    void this.notifier.notify({
      booking: added.booking,
      guestId: added.guestId,
      outcome: 'submission',
      writer: 'guest',
    });

    return { bookingId: added.booking._id.toString() };
  }

  /**
   * Access is read first, so lost access stays the uniform 404 rather than
   * a 409 that tells the guest the document is registered. If nothing
   * explains the failure, a release freed a place in between: a plain 409,
   * and the guest submits again.
   */
  private async explainFailedSubmission(
    guestLinkTokenHash: string,
    documentKey: string,
  ): Promise<Error> {
    const booking = await this.repository.findByGuestLinkToken(
      guestLinkTokenHash,
      new Date(),
    );

    if (!booking) {
      return registrationNotFound();
    }

    if (await this.repository.hasDuplicateDocument(booking._id, documentKey)) {
      return duplicateDocumentConflict();
    }

    if (!this.guestSlotService.hasPlaceForGuest(booking)) {
      return bookingFullConflict();
    }

    return registrationConflict();
  }
}
