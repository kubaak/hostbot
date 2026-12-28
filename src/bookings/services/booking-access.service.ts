import { Injectable } from '@nestjs/common';
import { getAccessExpiration } from '../../common/utilities/date.utils';
import {
  generateSecureToken,
  hashToken as hashAccessToken,
} from '../../common/utilities/token.utils';
import type {
  BookingDocument,
  CoordinatorAccess,
  GuestLinkAccess,
} from '../schemas/booking.schema';

export interface TokenGenerationResult<
  TAccess extends CoordinatorAccess | GuestLinkAccess,
> {
  rawToken: string;
  access: TAccess;
}

/** Access fields shared by coordinator access and the guest link. */
type RevocableAccess = Pick<
  CoordinatorAccess | GuestLinkAccess,
  'expiresAt' | 'revokedAt'
>;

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
    return this.createAccess(issuedAt, expiresAt);
  }

  /**
   * Creates new guest link access.
   *
   * Replacing the booking's guest link with this result stops the old link
   * from submitting registrations. Registrations already submitted through
   * it are kept.
   */
  createGuestLinkAccess(
    issuedAt: Date,
    expiresAt: Date,
  ): TokenGenerationResult<GuestLinkAccess> {
    return this.createAccess(issuedAt, expiresAt);
  }

  calculateAccessExpiration(checkIn: string, timeZone: string): Date {
    return getAccessExpiration(checkIn, timeZone);
  }

  /**
   * Recalculates access expiration after the booking check-in changes:
   * coordinator access and the guest link if generated.
   */
  updateAccessExpiration(
    booking: BookingDocument,
    checkIn: string,
    timeZone: string,
  ): Date {
    const expiresAt = this.calculateAccessExpiration(checkIn, timeZone);

    booking.coordinatorAccess.expiresAt = expiresAt;

    if (booking.guestLinkAccess) {
      booking.guestLinkAccess.expiresAt = expiresAt;
    }

    return expiresAt;
  }

  revokeCoordinatorAccess(booking: BookingDocument, revokedAt: Date): void {
    booking.coordinatorAccess.revokedAt = revokedAt;
  }

  /**
   * Revokes the guest link, so it submits nothing more.
   * Returns false when the booking has no active guest link.
   */
  revokeGuestLinkAccess(booking: BookingDocument, revokedAt: Date): boolean {
    if (
      !booking.guestLinkAccess ||
      !this.isActive(booking.guestLinkAccess, revokedAt)
    ) {
      return false;
    }

    booking.guestLinkAccess.revokedAt = revokedAt;

    return true;
  }

  isActive(access: RevocableAccess | undefined, now: Date): boolean {
    return (
      access !== undefined &&
      access.revokedAt === undefined &&
      access.expiresAt > now
    );
  }

  private createAccess(
    issuedAt: Date,
    expiresAt: Date,
  ): TokenGenerationResult<CoordinatorAccess & GuestLinkAccess> {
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
}
