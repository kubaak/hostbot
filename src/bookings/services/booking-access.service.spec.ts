import { BookingAccessService } from './booking-access.service';
import type { BookingDocument } from '../schemas/booking.schema';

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

  describe('createGuestLinkAccess', () => {
    it('creates a new guest link with a hashed token', () => {
      const expiresAt = new Date('2026-08-10');
      const issuedAt = new Date();

      const result = service.createGuestLinkAccess(issuedAt, expiresAt);

      expect(result.access.tokenHash).toBe(service.hashToken(result.rawToken));
      expect(result.access.expiresAt).toBe(expiresAt);
      expect(result.access.issuedAt).toBe(issuedAt);
      expect(result.access.revokedAt).toBeUndefined();
    });

    it('produces different tokens on each call', () => {
      const expiresAt = new Date('2026-08-10');
      const issuedAt = new Date();

      const result1 = service.createGuestLinkAccess(issuedAt, expiresAt);
      const result2 = service.createGuestLinkAccess(issuedAt, expiresAt);

      expect(result1.rawToken).not.toBe(result2.rawToken);
      expect(result1.access.tokenHash).not.toBe(result2.access.tokenHash);
    });
  });

  describe('isActive', () => {
    const now = new Date('2026-07-01T12:00:00Z');

    it.each([
      ['missing', undefined, false],
      [
        'revoked',
        {
          expiresAt: new Date('2026-08-01'),
          revokedAt: new Date('2026-06-30'),
        },
        false,
      ],
      ['expired', { expiresAt: now }, false],
      ['active', { expiresAt: new Date('2026-08-01') }, true],
    ])('is %s → %s', (_label, access, expected) => {
      expect(service.isActive(access, now)).toBe(expected);
    });
  });

  describe('updateAccessExpiration', () => {
    it('moves coordinator access and the guest link', () => {
      const old = new Date('2026-08-01');
      const booking = {
        coordinatorAccess: { expiresAt: old },
        guestLinkAccess: { expiresAt: old },
        guestRegistrations: [],
      } as unknown as BookingDocument;

      const expiresAt = service.updateAccessExpiration(
        booking,
        '2026-09-10',
        'Europe/Prague',
      );

      expect(expiresAt).toEqual(new Date('2026-09-09T22:00:00.000Z'));
      expect(booking.coordinatorAccess.expiresAt).toBe(expiresAt);
      expect(booking.guestLinkAccess?.expiresAt).toBe(expiresAt);
    });

    it('works before any guest link exists', () => {
      const booking = {
        coordinatorAccess: { expiresAt: new Date('2026-08-01') },
        guestRegistrations: [],
      } as unknown as BookingDocument;

      service.updateAccessExpiration(booking, '2026-09-10', 'Europe/Prague');

      expect(booking.guestLinkAccess).toBeUndefined();
    });
  });

  describe('revokeGuestLinkAccess', () => {
    const now = new Date('2026-07-01T12:00:00Z');

    it('revokes an active link', () => {
      const booking = {
        guestLinkAccess: { expiresAt: new Date('2026-08-01') },
      } as unknown as BookingDocument;

      expect(service.revokeGuestLinkAccess(booking, now)).toBe(true);
      expect(booking.guestLinkAccess?.revokedAt).toBe(now);
    });

    it('reports a missing or already revoked link', () => {
      expect(
        service.revokeGuestLinkAccess({} as unknown as BookingDocument, now),
      ).toBe(false);
      expect(
        service.revokeGuestLinkAccess(
          {
            guestLinkAccess: {
              expiresAt: new Date('2026-08-01'),
              revokedAt: new Date('2026-06-01'),
            },
          } as unknown as BookingDocument,
          now,
        ),
      ).toBe(false);
    });
  });
});
