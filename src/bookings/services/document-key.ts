import type { CitizenshipCode } from '../schemas/citizenship-code.enum';

/**
 * The key that must be unique among a booking's guest registrations:
 * citizenship plus the document number, ignoring case, whitespace and
 * dashes, so 'ab 123-45' and 'AB12345' are the same document.
 */
export function toDocumentKey(
  citizenshipCode: CitizenshipCode,
  documentNumber: string,
): string {
  const normalizedNumber = documentNumber
    .toUpperCase()
    .replace(/[\s\-‐-―−]/gu, '');

  return `${citizenshipCode}:${normalizedNumber}`;
}
