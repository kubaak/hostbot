import { createHash, randomBytes } from 'crypto';

/**
 * Generate a cryptographically secure random token.
 * The raw token should be used in URLs and returned to users.
 */
export function generateSecureToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Hash a token using SHA-256 for storage.
 * The raw token should never be stored.
 */
export function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}
