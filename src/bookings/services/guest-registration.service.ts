import { Injectable, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import type {
  BookingDocument,
  GuestAccess,
  GuestRegistration,
} from '../schemas/booking.schema';
import { BookingRepository } from '../repositories/booking.repository';
import type { GuestRegistrationWriteOutcome } from '../repositories/booking.repository';
import { BookingMapper } from '../mappers/booking.mapper';
import { BookingAccessService } from './booking-access.service';
import { GuestSlotService } from './guest-slot.service';
import { GuestRegistrationNotifier } from '../../notifications/guest-registration-notifier';
import { PublicGuestSubmissionDto } from '../dto/guest.dto';
import {
  GuestRegistrationResponseDto,
  PublicGuestRegistrationResponseDto,
} from '../dto/guest-response.dto';

interface GuestAccessContext {
  tokenHash: string;
  booking: BookingDocument;
  /** A token-matched slot always has access. */
  slot: GuestRegistration & { access: GuestAccess };
}

/** A guest's write through their guest link, with its outcome. */
export interface GuestRegistrationWrite {
  registration: GuestRegistrationResponseDto;
  outcome: GuestRegistrationWriteOutcome;
}

/**
 * Application service for public guest registration operations.
 *
 * The raw guest token is received from the scoped HttpOnly cookie.
 * The service hashes the token and authorizes access to one embedded
 * guest-registration slot.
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
   * Validates a guest token during public session exchange.
   *
   * Returns the intended registration identity and HttpOnly cookie expiry
   * from the same validated token context.
   */
  async validateToken(
    guestToken: string,
  ): Promise<{ guestId: string; expiresAt: Date }> {
    const { slot } = await this.findGuestAccessContext(guestToken, new Date());

    return { guestId: slot._id.toString(), expiresAt: slot.access.expiresAt };
  }

  /**
   * Returns the registration associated with the current guest token.
   */
  async getRegistration(
    guestToken: string,
  ): Promise<PublicGuestRegistrationResponseDto> {
    const { booking, slot } = await this.findGuestAccessContext(
      guestToken,
      new Date(),
    );

    return this.mapper.toPublicGuestRegistrationResponse(booking, slot);
  }

  /**
   * Writes the guest's details: a submission for a pending guest
   * registration, a correction for an already submitted one.
   *
   * The repository repeats all token authorization conditions during the
   * atomic write, protecting against concurrent expiration or revocation.
   * With `expectedUpdatedAt`, a draft based on an older write gets a 409
   * instead of overwriting newer details.
   */
  async writeRegistration(
    guestToken: string,
    dto: PublicGuestSubmissionDto,
  ): Promise<GuestRegistrationResponseDto> {
    const { registration } = await this.writeRegistrationWithOutcome(
      guestToken,
      dto,
    );

    return registration;
  }

  /**
   * Same write as `writeRegistration`, also reporting whether it was a
   * submission or a correction. For internal callers such as the
   * guest registration notification; HTTP responses carry only the
   * registration.
   */
  async writeRegistrationWithOutcome(
    guestToken: string,
    dto: PublicGuestSubmissionDto,
  ): Promise<GuestRegistrationWrite> {
    const { booking, slot, tokenHash } = await this.findGuestAccessContext(
      guestToken,
      new Date(),
    );

    // ObjectId comparison, so an uppercase hex identity still matches.
    if (!slot._id.equals(dto.guestId)) {
      throw this.registrationNotFound();
    }

    const expectedUpdatedAt = this.guestSlotService.assertExpectedUpdatedAt(
      slot,
      dto.expectedUpdatedAt,
    );

    const details = this.guestSlotService.createGuestDetails(dto);

    /*
     * Use a new timestamp for the write so the atomic repository query
     * validates expiration against the actual update time rather than the
     * earlier read time.
     */
    const writeTime = new Date();

    const result = await this.repository.updateGuestRegistrationByToken(
      booking._id,
      tokenHash,
      slot._id,
      details,
      writeTime,
      expectedUpdatedAt,
    );

    if (!result) {
      throw await this.explainFailedWrite(guestToken, slot._id);
    }

    // Best-effort and not awaited: the guest's response never waits for or
    // fails because of the email. The notifier handles its own errors.
    void this.notifier.notify({
      booking: result.booking,
      guestId: slot._id,
      outcome: result.outcome,
      writer: 'guest',
    });

    const updatedSlot = this.guestSlotService.findSlot(
      result.booking,
      slot._id.toString(),
    );

    return {
      // The coordinator may hold this link's token, so the response must not
      // echo details the link may not show.
      registration: this.mapper.toGuestRegistrationResponse(updatedSlot, {
        throughGuestLink: true,
      }),
      outcome: result.outcome,
    };
  }

  /**
   * The atomic write found nothing to update. If the same slot is still
   * accessible, the slot changed concurrently, which is a retryable 409.
   * Otherwise access ended, which stays a uniform 404.
   */
  private async explainFailedWrite(
    guestToken: string,
    guestId: Types.ObjectId,
  ): Promise<Error> {
    try {
      const { slot } = await this.findGuestAccessContext(
        guestToken,
        new Date(),
      );

      if (slot._id.equals(guestId)) {
        return this.guestSlotService.registrationConflict();
      }
    } catch (error) {
      // Only lost access becomes the uniform 404; a database failure must
      // surface as itself rather than look like an ended session.
      if (!(error instanceof NotFoundException)) throw error;
    }

    return this.registrationNotFound();
  }

  private async findGuestAccessContext(
    guestToken: string,
    now: Date,
  ): Promise<GuestAccessContext> {
    const tokenHash = this.accessService.hashToken(guestToken);

    const booking = await this.repository.findByGuestToken(tokenHash, now);

    if (!booking) {
      throw this.registrationNotFound();
    }

    const slot = this.guestSlotService.findSlotByTokenHash(booking, tokenHash);

    if (!slot?.access) {
      throw this.registrationNotFound();
    }

    return {
      tokenHash,
      booking,
      slot: slot as GuestRegistration & { access: GuestAccess },
    };
  }

  private registrationNotFound(): NotFoundException {
    return new NotFoundException('Registration not found');
  }
}
