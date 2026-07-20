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

/**
 * Verify that a raw token matches a stored hash.
 */
export function verifyToken(rawToken: string, hashedToken: string): boolean {
  const hash = hashToken(rawToken);
  // Use timing-safe comparison to prevent timing attacks
  if (hash.length !== hashedToken.length) {
    return false;
  }
  let result = 0;
  for (let i = 0; i < hash.length; i++) {
    result |= hash.charCodeAt(i) ^ hashedToken.charCodeAt(i);
  }
  return result === 0;
}
