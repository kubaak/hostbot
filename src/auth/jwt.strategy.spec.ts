import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { model, Types } from 'mongoose';
import { JwtStrategy } from './strategies/jwt.strategy';
import { HostsService } from '../hosts/hosts.service';
import { AUTH_COOKIE_NAME } from './auth.constants';
import type { AuthenticatedHost } from './interfaces/authenticated-host.interface';
import { Host, HostDocument, HostSchema } from '../hosts/schemas/host.schema';

const HostModel = model<Host>('JwtStrategyTestHost', HostSchema);

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let hostsService: jest.Mocked<HostsService>;

  let mockHost: HostDocument;

  beforeEach(async () => {
    mockHost = new HostModel({
      _id: new Types.ObjectId('507f1f77bcf86cd799439011'),
      email: 'test@example.com',
      displayName: 'Test Host',
      passwordHash: '$2b$12$hashedpassword',
      isActive: true,
      createdAt: new Date('2026-07-15T14:00:00.000Z'),
      updatedAt: new Date('2026-07-15T14:00:00.000Z'),
    });

    const mockHostsService = {
      findActiveById: jest.fn(),
    };

    const mockConfigService = {
      getOrThrow: jest.fn().mockImplementation((key: string) => {
        if (key === 'JWT_SECRET') return 'test-secret';
        return null;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JwtStrategy,
        {
          provide: HostsService,
          useValue: mockHostsService,
        },
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    strategy = module.get<JwtStrategy>(JwtStrategy);
    hostsService = module.get(HostsService);
  });

  describe('validate', () => {
    it('should return { hostId } for valid payload', async () => {
      hostsService.findActiveById.mockResolvedValue(mockHost);

      const result = await strategy.validate({
        sub: '507f1f77bcf86cd799439011',
      });

      expect(result).toEqual({
        hostId: '507f1f77bcf86cd799439011',
      });
    });

    it('should throw UnauthorizedException for invalid MongoDB ID', async () => {
      await expect(strategy.validate({ sub: 'invalid-id' })).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should throw UnauthorizedException for missing sub', async () => {
      await expect(
        // @ts-expect-error Deliberately omit sub to test malformed runtime payloads.
        strategy.validate({}),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException when host not found', async () => {
      hostsService.findActiveById.mockResolvedValue(null);

      await expect(
        strategy.validate({ sub: '507f1f77bcf86cd799439011' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    it('should throw UnauthorizedException for inactive host', async () => {
      hostsService.findActiveById.mockResolvedValue(null); // Service returns null for inactive hosts

      await expect(
        strategy.validate({ sub: '507f1f77bcf86cd799439011' }),
      ).rejects.toThrow(UnauthorizedException);
    });

    describe('session version', () => {
      const sub = '507f1f77bcf86cd799439011';

      beforeEach(() => {
        hostsService.findActiveById.mockResolvedValue(mockHost);
      });

      it('accepts a matching version', async () => {
        mockHost.sessionVersion = 2;

        await expect(strategy.validate({ sub, sv: 2 })).resolves.toEqual({
          hostId: sub,
        });
      });

      it('rejects a mismatching version', async () => {
        mockHost.sessionVersion = 2;

        await expect(strategy.validate({ sub, sv: 1 })).rejects.toThrow(
          UnauthorizedException,
        );
      });

      it('accepts a token without sv for a host without the field', async () => {
        await expect(strategy.validate({ sub })).resolves.toEqual({
          hostId: sub,
        });
      });

      it('accepts an explicit sv 0 for a host without the field', async () => {
        await expect(strategy.validate({ sub, sv: 0 })).resolves.toEqual({
          hostId: sub,
        });
      });

      it('rejects an explicit sv 1 for a host without the field', async () => {
        await expect(strategy.validate({ sub, sv: 1 })).rejects.toThrow(
          UnauthorizedException,
        );
      });

      it('rejects a token without sv for a host at version 1', async () => {
        mockHost.sessionVersion = 1;

        await expect(strategy.validate({ sub })).rejects.toThrow(
          UnauthorizedException,
        );
      });

      it.each([['1'], [1.5], [-1], [null], [NaN]])(
        'rejects an invalid sv (%p)',
        async (sv) => {
          await expect(
            strategy.validate({ sub, sv: sv as unknown as number }),
          ).rejects.toThrow(UnauthorizedException);
        },
      );
    });
  });
  describe('JWT extraction from cookies', () => {
    function authenticate(
      request: Partial<Request>,
    ): Promise<AuthenticatedHost> {
      return new Promise<AuthenticatedHost>((resolve, reject) => {
        strategy.success = resolve;
        strategy.fail = (challenge: Error | string | number) => {
          reject(
            challenge instanceof Error
              ? challenge
              : new Error(String(challenge)),
          );
        };
        strategy.error = reject;
        strategy.authenticate(request as Request);
      });
    }

    it('should authenticate using the token from the auth cookie', async () => {
      const jwtService = new JwtService({ secret: 'test-secret' });
      const token = jwtService.sign(
        { sub: '507f1f77bcf86cd799439011' },
        { noTimestamp: true },
      );
      hostsService.findActiveById.mockResolvedValue(mockHost);

      await expect(
        authenticate({ cookies: { [AUTH_COOKIE_NAME]: token } }),
      ).resolves.toEqual({ hostId: '507f1f77bcf86cd799439011' });
    });

    it.each([
      ['missing cookies object', {}],
      ['missing auth cookie', { cookies: {} }],
      ['numeric auth cookie', { cookies: { [AUTH_COOKIE_NAME]: 123 } }],
      ['null auth cookie', { cookies: { [AUTH_COOKIE_NAME]: null } }],
      ['array auth cookie', { cookies: { [AUTH_COOKIE_NAME]: ['jwt-token'] } }],
    ])('should reject a request with %s', async (_scenario, request) => {
      await expect(authenticate(request)).rejects.toThrow('No auth token');
    });
  });
});
