import { Injectable, NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import type { BookingDocument } from '../schemas/booking.schema';
import { BookingRepository } from '../repositories/booking.repository';
import { BookingMapper } from '../mappers/booking.mapper';
import { BookingAccessService } from './booking-access.service';
import {
  CoordinatorBookingResponseDto,
  RegenerateGuestTokenResponseDto,
} from '../dto/coordinator.dto';

interface CoordinatorAccessContext {
  tokenHash: string;
  booking: BookingDocument;
}

/**
 * Application service for public coordinator operations.
 *
 * Coordinator access is scoped to one booking and must not expose guest
 * personal information.
 */
@Injectable()
export class CoordinatorBookingService {
  constructor(
    private readonly repository: BookingRepository,
    private readonly mapper: BookingMapper,
    private readonly accessService: BookingAccessService,
  ) {}

  /**
   * Validates a coordinator token during public session exchange.
   *
   * Returns the booking the token gives access to, and the expiration used
   * for the coordinator HttpOnly cookie.
   */
  async validateToken(
    coordinatorToken: string,
  ): Promise<{ bookingId: string; expiresAt: Date }> {
    const { booking } = await this.findCoordinatorAccessContext(
      coordinatorToken,
      new Date(),
    );

    return {
      bookingId: booking._id.toString(),
      expiresAt: booking.coordinatorAccess.expiresAt,
    };
  }

  /**
   * Returns the coordinator-facing booking representation.
   */
  async getBooking(
    coordinatorToken: string,
  ): Promise<CoordinatorBookingResponseDto> {
    const now = new Date();

    const { booking } = await this.findCoordinatorAccessContext(
      coordinatorToken,
      now,
    );

    return this.mapper.toCoordinatorBookingResponse(booking, now);
  }

  /**
   * Generates or replaces access for one guest slot.
   *
   * The repository rechecks coordinator authorization, expiration, and guest
   * slot membership during the atomic write.
   */
  async generateGuestToken(
    coordinatorToken: string,
    guestId: string,
  ): Promise<RegenerateGuestTokenResponseDto> {
    const guestObjectId = this.toObjectId(guestId);

    const { booking, tokenHash: coordinatorTokenHash } =
      await this.findCoordinatorAccessContext(coordinatorToken, new Date());

    const expectedExpiresAt = booking.coordinatorAccess.expiresAt;

    const writeTime = new Date();

    const { rawToken: guestToken, access } =
      this.accessService.rotateGuestAccess(expectedExpiresAt, writeTime);

    const rotated = await this.repository.rotateGuestAccessByCoordinator(
      coordinatorTokenHash,
      guestObjectId,
      expectedExpiresAt,
      access.tokenHash,
      writeTime,
    );

    if (!rotated) {
      throw this.registrationNotFound();
    }

    return Object.assign(new RegenerateGuestTokenResponseDto(), {
      guestToken,
    });
  }

  /**
   * Revokes access for one guest slot.
   *
   * Coordinator authorization and guest access state are checked during the
   * atomic write.
   */
  async revokeGuestAccess(
    coordinatorToken: string,
    guestId: string,
  ): Promise<{ revoked: boolean }> {
    const coordinatorTokenHash = this.accessService.hashToken(coordinatorToken);

    const guestObjectId = this.toObjectId(guestId);

    const revoked = await this.repository.revokeGuestAccessByCoordinator(
      coordinatorTokenHash,
      guestObjectId,
      new Date(),
    );

    if (!revoked) {
      throw this.registrationNotFound();
    }

    return {
      revoked: true,
    };
  }

  private async findCoordinatorAccessContext(
    coordinatorToken: string,
    now: Date,
  ): Promise<CoordinatorAccessContext> {
    const tokenHash = this.accessService.hashToken(coordinatorToken);

    const booking = await this.repository.findByCoordinatorToken(
      tokenHash,
      now,
    );

    if (!booking) {
      throw this.registrationNotFound();
    }

    return {
      tokenHash,
      booking,
    };
  }

  /**
   * Invalid IDs use the same public response as invalid, expired, or revoked
   * access so callers cannot infer credential state.
   */
  private toObjectId(value: string): Types.ObjectId {
    if (!Types.ObjectId.isValid(value)) {
      throw this.registrationNotFound();
    }

    return new Types.ObjectId(value);
  }

  private registrationNotFound(): NotFoundException {
    return new NotFoundException('Registration not found');
  }
}
