import { hashToken } from '../../common/utilities/token.utils';
import type { GuestAccess } from '../schemas/booking.schema';
import { getAccessExpiration } from '../../common/utilities/date.utils';

/**
 * Test utilities for BookingAccessService.
 * Contains helper functions that are only used by tests.
 */

/**
 * Create guest access object - used only in tests.
 */
export function createGuestAccess(
  rawToken: string,
  issuedAt: Date,
  expiresAt: Date,
): { rawToken: string; access: GuestAccess } {
  const access: GuestAccess = {
    tokenHash: hashToken(rawToken),
    issuedAt,
    expiresAt,
  };

  return {
    rawToken,
    access,
  };
}

/**
 * Check whether guest access is currently active - used only in tests.
 */
export function isGuestAccessActive(access: GuestAccess | undefined): boolean {
  if (!access) {
    return false;
  }

  const now = new Date();

  return (
    access.revokedAt === undefined && access.expiresAt.getTime() > now.getTime()
  );
}

/**
 * Update all existing guest access expirations - used only in tests.
 * Returns the new expiration date.
 */
export function updateAccessExpiration(
  slots: Array<{ access?: GuestAccess }>,
  newCheckIn: string,
  timeZone: string,
): Date {
  const newExpiresAt = getAccessExpiration(newCheckIn, timeZone);

  for (const slot of slots) {
    if (slot.access) {
      slot.access.expiresAt = newExpiresAt;
    }
  }

  return newExpiresAt;
}
