import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  BookingDocument,
  GuestRegistration,
} from '../schemas/booking.schema';
import { BookingRepository } from '../repositories/booking.repository';
import { BookingMapper } from '../mappers/booking.mapper';
import { BookingAccessService } from './booking-access.service';
import { GuestSlotService } from './guest-slot.service';
import { GuestDto } from '../dto/guest.dto';
import {
  GuestRegistrationResponseDto,
  PublicGuestRegistrationResponseDto,
} from '../dto/guest-response.dto';

interface GuestAccessContext {
  tokenHash: string;
  booking: BookingDocument;
  slot: GuestRegistration;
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
  ) {}

  /**
   * Validates a guest token during public session exchange.
   *
   * Returns the access expiration used for the HttpOnly cookie.
   */
  async validateToken(guestToken: string): Promise<Date> {
    const { slot } = await this.findGuestAccessContext(guestToken, new Date());

    if (!slot.access) {
      throw this.registrationNotFound();
    }

    return slot.access.expiresAt;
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
   * Submits a pending registration or updates an already submitted one.
   *
   * The repository repeats all token authorization conditions during the
   * atomic write, protecting against concurrent expiration or revocation.
   */
  async submitRegistration(
    guestToken: string,
    dto: GuestDto,
  ): Promise<GuestRegistrationResponseDto> {
    const { booking, slot, tokenHash } = await this.findGuestAccessContext(
      guestToken,
      new Date(),
    );

    const details = this.guestSlotService.createGuestDetails(dto);

    /*
     * Use a new timestamp for the write so the atomic repository query
     * validates expiration against the actual update time rather than the
     * earlier read time.
     */
    const writeTime = new Date();

    const updatedBooking = await this.repository.updateGuestRegistrationByToken(
      booking._id,
      tokenHash,
      slot._id,
      details,
      writeTime,
    );

    if (!updatedBooking) {
      throw this.registrationNotFound();
    }

    const updatedSlot = this.guestSlotService.findSlot(
      updatedBooking,
      slot._id.toString(),
    );

    return this.mapper.toGuestRegistrationResponse(updatedSlot);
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
      slot,
    };
  }

  private registrationNotFound(): NotFoundException {
    return new NotFoundException('Registration not found');
  }
}
