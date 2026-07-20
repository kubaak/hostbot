import { BookingAccessService } from './booking-access.service';
import {
  createGuestAccess,
  isGuestAccessActive,
  updateAccessExpiration,
} from './booking-access.service.spec-utils';

describe('BookingAccessService', () => {
  let service: BookingAccessService;

  beforeEach(() => {
    service = new BookingAccessService();
  });

  describe('generateRawToken', () => {
    it('should generate a secure random token', () => {
      const token = service.generateRawToken();

      expect(token).toBeDefined();
      expect(typeof token).toBe('string');
      expect(token.length).toBeGreaterThan(20);
    });

    it('should generate unique tokens', () => {
      const token1 = service.generateRawToken();
      const token2 = service.generateRawToken();

      expect(token1).not.toBe(token2);
    });
  });

  describe('hashToken', () => {
    it('should hash a token using SHA-256', () => {
      const rawToken = 'test-token-123';
      const hash = service.hashToken(rawToken);

      expect(hash).toBeDefined();
      expect(hash.length).toBe(64); // SHA-256 produces 64 hex chars
      expect(hash).not.toBe(rawToken);
    });

    it('should produce consistent hashes for same input', () => {
      const rawToken = 'test-token-123';
      const hash1 = service.hashToken(rawToken);
      const hash2 = service.hashToken(rawToken);

      expect(hash1).toBe(hash2);
    });

    it('should produce different hashes for different inputs', () => {
      const hash1 = service.hashToken('token-1');
      const hash2 = service.hashToken('token-2');

      expect(hash1).not.toBe(hash2);
    });
  });

  describe('createCoordinatorAccess', () => {
    it('should create coordinator access with hashed token', () => {
      const issuedAt = new Date('2026-07-01');
      const expiresAt = new Date('2026-08-10');

      const result = service.createCoordinatorAccess(issuedAt, expiresAt);

      expect(result.rawToken).toBeDefined();
      expect(typeof result.rawToken).toBe('string');
      expect(result.rawToken.length).toBeGreaterThan(20);
      expect(result.access.tokenHash).toBe(service.hashToken(result.rawToken));
      expect(result.access.issuedAt).toBe(issuedAt);
      expect(result.access.expiresAt).toBe(expiresAt);
      expect(result.access.revokedAt).toBeUndefined();
    });

    it('should generate different tokens on each call', () => {
      const issuedAt = new Date('2026-07-01');
      const expiresAt = new Date('2026-08-10');

      const result1 = service.createCoordinatorAccess(issuedAt, expiresAt);
      const result2 = service.createCoordinatorAccess(issuedAt, expiresAt);

      expect(result1.rawToken).not.toBe(result2.rawToken);
      expect(result1.access.tokenHash).not.toBe(result2.access.tokenHash);
    });
  });

  describe('rotateGuestAccess', () => {
    it('should create new access with new token', () => {
      const expiresAt = new Date('2026-08-10');
      const issuedAt = new Date();

      const result = service.rotateGuestAccess(expiresAt, issuedAt);

      expect(result.rawToken).toBeDefined();
      expect(result.access.tokenHash).toBeDefined();
      expect(result.access.expiresAt).toBe(expiresAt);
      expect(result.access.issuedAt).toBe(issuedAt);
    });

    it('should produce different tokens on each call', () => {
      const expiresAt = new Date('2026-08-10');
      const issuedAt = new Date();

      const result1 = service.rotateGuestAccess(expiresAt, issuedAt);
      const result2 = service.rotateGuestAccess(expiresAt, issuedAt);

      expect(result1.rawToken).not.toBe(result2.rawToken);
      expect(result1.access.tokenHash).not.toBe(result2.access.tokenHash);
    });
  });
});

describe('BookingAccessService test utilities', () => {
  describe('createGuestAccess', () => {
    it('should create guest access with hashed token', () => {
      const rawToken = 'raw-guest-token';
      const issuedAt = new Date('2026-07-01');
      const expiresAt = new Date('2026-08-10');

      const result = createGuestAccess(rawToken, issuedAt, expiresAt);

      expect(result.rawToken).toBe(rawToken);
      expect(result.access.tokenHash).toBeDefined();
      expect(result.access.issuedAt).toBe(issuedAt);
      expect(result.access.expiresAt).toBe(expiresAt);
      expect(result.access.revokedAt).toBeUndefined();
    });
  });

  describe('isGuestAccessActive', () => {
    it('should return false for undefined access', () => {
      expect(isGuestAccessActive(undefined)).toBe(false);
    });

    it('should return false for revoked access', () => {
      const access = {
        tokenHash: 'hash',
        issuedAt: new Date(),
        expiresAt: new Date(Date.now() + 86400000),
        revokedAt: new Date(),
      };

      expect(isGuestAccessActive(access)).toBe(false);
    });

    it('should return false for expired access', () => {
      const access = {
        tokenHash: 'hash',
        issuedAt: new Date(Date.now() - 172800000),
        expiresAt: new Date(Date.now() - 86400000),
      };

      expect(isGuestAccessActive(access)).toBe(false);
    });

    it('should return true for valid active access', () => {
      const access = {
        tokenHash: 'hash',
        issuedAt: new Date(),
        expiresAt: new Date(Date.now() + 86400000),
      };

      expect(isGuestAccessActive(access)).toBe(true);
    });
  });

  describe('updateAccessExpiration', () => {
    it('should update expiration on slots with access', () => {
      const slots = [
        {
          access: {
            tokenHash: 'hash1',
            issuedAt: new Date(),
            expiresAt: new Date('2026-08-10'),
          },
        },
        { access: undefined },
        {
          access: {
            tokenHash: 'hash2',
            issuedAt: new Date(),
            expiresAt: new Date('2026-08-10'),
          },
        },
      ];
      const newCheckIn = '2026-08-15';
      const timeZone = 'Europe/Prague';

      const newExpiresAt = updateAccessExpiration(slots, newCheckIn, timeZone);

      expect(slots[0].access?.expiresAt).toBe(newExpiresAt);
      expect(slots[1].access).toBeUndefined();
      expect(slots[2].access?.expiresAt).toBe(newExpiresAt);
    });

    it('should not create access on slots without access', () => {
      const slots = [{ access: undefined }];
      const newCheckIn = '2026-08-15';
      const timeZone = 'Europe/Prague';

      updateAccessExpiration(slots, newCheckIn, timeZone);

      expect(slots[0].access).toBeUndefined();
    });
  });
});
