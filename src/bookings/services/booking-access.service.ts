import { Injectable } from '@nestjs/common';
import { getAccessExpiration } from '../../common/utilities/date.utils';
import {
  generateSecureToken,
  hashToken as hashAccessToken,
} from '../../common/utilities/token.utils';
import type {
  BookingDocument,
  CoordinatorAccess,
  GuestAccess,
  GuestRegistration,
} from '../schemas/booking.schema';

export interface TokenGenerationResult<
  TAccess extends CoordinatorAccess | GuestAccess,
> {
  rawToken: string;
  access: TAccess;
}

/**
 * Owns booking-scoped token creation, hashing, expiration, and revocation.
 *
 * This service only creates and mutates in-memory access objects.
 * It does not query or persist data.
 */
@Injectable()
export class BookingAccessService {
  generateRawToken(): string {
    return generateSecureToken();
  }

  hashToken(rawToken: string): string {
    return hashAccessToken(rawToken);
  }

  /**
   * Creates new coordinator access.
   *
   * Replacing the existing coordinator access object with this result rotates
   * the token and removes any previous revokedAt value.
   */
  createCoordinatorAccess(
    issuedAt: Date,
    expiresAt: Date,
  ): TokenGenerationResult<CoordinatorAccess> {
    const rawToken = this.generateRawToken();

    return {
      rawToken,
      access: {
        tokenHash: this.hashToken(rawToken),
        issuedAt,
        expiresAt,
      },
    };
  }

  /**
   * Creates new guest access.
   *
   * Assigning the returned access object to a guest slot invalidates the
   * previous guest token because the stored hash is replaced.
   */
  rotateGuestAccess(
    expiresAt: Date,
    issuedAt: Date,
  ): TokenGenerationResult<GuestAccess> {
    const rawToken = this.generateRawToken();

    return {
      rawToken,
      access: {
        tokenHash: this.hashToken(rawToken),
        issuedAt,
        expiresAt,
      },
    };
  }

  calculateAccessExpiration(checkIn: string, timeZone: string): Date {
    return getAccessExpiration(checkIn, timeZone);
  }

  /**
   * Recalculates access expiration after the booking check-in changes.
   *
   * Coordinator access is always updated. Guest slots are updated only when
   * access has already been generated.
   */
  updateAccessExpiration(
    booking: BookingDocument,
    checkIn: string,
    timeZone: string,
  ): Date {
    const expiresAt = this.calculateAccessExpiration(checkIn, timeZone);

    booking.coordinatorAccess.expiresAt = expiresAt;

    for (const guestRegistration of booking.guestRegistrations) {
      if (guestRegistration.access) {
        guestRegistration.access.expiresAt = expiresAt;
      }
    }

    return expiresAt;
  }

  /**
   * Revokes existing guest access.
   *
   * Returns false when the guest slot does not have generated access.
   */
  revokeGuestAccess(
    guestRegistration: GuestRegistration,
    revokedAt: Date,
  ): boolean {
    if (!guestRegistration.access) {
      return false;
    }

    guestRegistration.access.revokedAt = revokedAt;

    return true;
  }

  revokeCoordinatorAccess(booking: BookingDocument, revokedAt: Date): void {
    booking.coordinatorAccess.revokedAt = revokedAt;
  }

  isGuestAccessActive(
    guestRegistration: GuestRegistration,
    now: Date,
  ): boolean {
    const access = guestRegistration.access;

    return (
      access !== undefined &&
      access.revokedAt === undefined &&
      access.expiresAt > now
    );
  }
}
