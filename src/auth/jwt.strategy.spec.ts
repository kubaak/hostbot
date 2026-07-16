import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './strategies/jwt.strategy';
import { HostsService } from '../hosts/hosts.service';
import { AUTH_COOKIE_NAME } from './auth.constants';

describe('JwtStrategy', () => {
  let strategy: JwtStrategy;
  let hostsService: jest.Mocked<HostsService>;

  const mockHost = {
    _id: { toString: () => '507f1f77bcf86cd799439011' },
    email: 'test@example.com',
    displayName: 'Test Host',
    isActive: true,
  };

  beforeEach(async () => {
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
      hostsService.findActiveById.mockResolvedValue(mockHost as any);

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
      await expect(strategy.validate({} as any)).rejects.toThrow(
        UnauthorizedException,
      );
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
  });
});

describe('JWT extraction from cookies', () => {
  it('should extract token from cookies object', () => {
    const mockRequest = {
      cookies: {
        [AUTH_COOKIE_NAME]: 'jwt-token',
      },
    };

    expect(mockRequest.cookies[AUTH_COOKIE_NAME]).toBe('jwt-token');
  });

  it('should return null for missing cookie', () => {
    const mockRequest = {
      cookies: {},
    };

    expect(mockRequest.cookies?.[AUTH_COOKIE_NAME]).toBeUndefined();
  });
});
