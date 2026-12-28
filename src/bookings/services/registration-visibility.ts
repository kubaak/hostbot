import type { GuestRegistration } from '../schemas/booking.schema';
import { GuestRegistrationStatus } from '../schemas/booking.schema';
import { RegistrationAuthor } from '../schemas/registration-author.enum';

/**
 * Whether the details count as guest-written. A submitted registration
 * without an author counts as guest-written, failing closed.
 */
export function isGuestWritten(
  slot: Pick<GuestRegistration, 'status' | 'author'>,
): boolean {
  if (slot.author !== undefined) {
    return slot.author === RegistrationAuthor.Guest;
  }

  return slot.status === GuestRegistrationStatus.Submitted;
}

/** The author to report: a submitted registration without one is the guest's. */
export function effectiveAuthor(
  slot: Pick<GuestRegistration, 'status' | 'author'>,
): RegistrationAuthor | undefined {
  if (slot.author !== undefined) return slot.author;

  return slot.status === GuestRegistrationStatus.Submitted
    ? RegistrationAuthor.Guest
    : undefined;
}

/** The author after a host write: only filling a pending slot sets it. */
export function authorAfterHostWrite(
  slot: Pick<GuestRegistration, 'status' | 'author'>,
): RegistrationAuthor | undefined {
  if (slot.status === GuestRegistrationStatus.Pending) {
    return RegistrationAuthor.Host;
  }

  // Keeps a missing author missing, so the registration stays guest-written
  // after a host correction.
  return slot.author;
}
