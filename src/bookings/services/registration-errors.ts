import { ConflictException, NotFoundException } from '@nestjs/common';

/**
 * Codes on 409 bodies the SPA tells apart. Other 409s (a stale draft, a lost
 * race) carry no code and mean "reload and try again".
 */
export enum RegistrationConflictCode {
  /** Another registration of the booking has the same document. */
  DuplicateDocument = 'DUPLICATE_DOCUMENT',
  /** No pending registration is left for a guest to submit. */
  BookingFull = 'BOOKING_FULL',
}

function codedConflict(
  code: RegistrationConflictCode,
  message: string,
): ConflictException {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    message,
    code,
  });
}

/** Does not say which registration holds the document. */
export function duplicateDocumentConflict(): ConflictException {
  return codedConflict(
    RegistrationConflictCode.DuplicateDocument,
    'This document is already registered for this booking; contact your coordinator.',
  );
}

export function bookingFullConflict(): ConflictException {
  return codedConflict(
    RegistrationConflictCode.BookingFull,
    'All guests of this booking are already registered; contact your coordinator.',
  );
}

export function registrationConflict(): ConflictException {
  return new ConflictException(
    'Guest registration was modified by another request. Reload it and try again.',
  );
}

/** The uniform public answer for invalid, expired, revoked or closed access. */
export function registrationNotFound(): NotFoundException {
  return new NotFoundException('Registration not found');
}
