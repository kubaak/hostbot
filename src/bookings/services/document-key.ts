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

const SEPARATORS = '[\\s\\-‐-―−]*';

/**
 * A Mongo condition on a guest registration that holds the document of
 * `documentKey`. Registrations saved before the key existed have none, so
 * their citizenship and number are compared the same way the key is built.
 */
export function documentHolderCondition(
  documentKey: string,
): Record<string, unknown> {
  const separator = documentKey.indexOf(':');
  const citizenshipCode = documentKey.slice(0, separator);
  const number = documentKey.slice(separator + 1);
  const pattern = [...number]
    .map((character) => character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join(SEPARATORS);

  return {
    $or: [
      { 'details.documentKey': documentKey },
      {
        'details.documentKey': { $exists: false },
        'details.citizenshipCode': citizenshipCode,
        'details.documentNumber': {
          $regex: `^${SEPARATORS}${pattern}${SEPARATORS}$`,
          $options: 'i',
        },
      },
    ],
  };
}
