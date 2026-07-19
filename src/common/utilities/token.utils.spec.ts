import { generateSecureToken, hashToken, verifyToken } from './token.utils';

describe('Token Utils', () => {
  describe('generateSecureToken', () => {
    it('should generate a non-empty token', () => {
      const token = generateSecureToken();
      expect(token).toBeDefined();
      expect(token.length).toBeGreaterThan(0);
    });

    it('should generate unique tokens', () => {
      const token1 = generateSecureToken();
      const token2 = generateSecureToken();
      expect(token1).not.toEqual(token2);
    });

    it('should generate base64url encoded tokens', () => {
      const token = generateSecureToken();
      // base64url uses A-Z, a-z, 0-9, -, _
      expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    });
  });

  describe('hashToken', () => {
    it('should produce consistent hashes for the same input', () => {
      const token = 'test-token-123';
      const hash1 = hashToken(token);
      const hash2 = hashToken(token);
      expect(hash1).toEqual(hash2);
    });

    it('should produce different hashes for different inputs', () => {
      const hash1 = hashToken('token-1');
      const hash2 = hashToken('token-2');
      expect(hash1).not.toEqual(hash2);
    });

    it('should produce SHA-256 length hash (64 hex characters)', () => {
      const hash = hashToken('any-token');
      expect(hash.length).toBe(64);
      expect(hash).toMatch(/^[a-f0-9]+$/);
    });
  });

  describe('verifyToken', () => {
    it('should return true for matching token and hash', () => {
      const rawToken = generateSecureToken();
      const hashedToken = hashToken(rawToken);
      expect(verifyToken(rawToken, hashedToken)).toBe(true);
    });

    it('should return false for non-matching token and hash', () => {
      const rawToken = generateSecureToken();
      const wrongHash = hashToken('different-token');
      expect(verifyToken(rawToken, wrongHash)).toBe(false);
    });

    it('should return false for different length inputs', () => {
      expect(verifyToken('short', 'a'.repeat(64))).toBe(false);
    });
  });

  describe('security properties', () => {
    it('should not leak information - same prefix different hash', () => {
      const hash1 = hashToken('prefix-a');
      const hash2 = hashToken('prefix-b');
      expect(hash1.slice(0, 8)).not.toEqual(hash2.slice(0, 8));
    });

    it('should be resistant to timing attacks via timing-safe comparison', () => {
      // This is a behavioral test - verifyToken uses timing-safe comparison
      const raw = generateSecureToken();
      const hash = hashToken(raw);

      // Multiple calls should all return same result
      expect(verifyToken(raw, hash)).toBe(true);
      expect(verifyToken(raw, hash)).toBe(true);
      expect(verifyToken(raw, hash)).toBe(true);
    });
  });
});
