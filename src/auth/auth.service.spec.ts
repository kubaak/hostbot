import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { model, Types } from 'mongoose';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import type { JwtPayload } from './interfaces/jwt-payload.interface';
import { HostsService } from '../hosts/hosts.service';
import { SignInDto } from './dto/signin.dto';
import { Host, HostDocument, HostSchema } from '../hosts/schemas/host.schema';

jest.mock('bcrypt');

const HostModel = model<Host>('AuthServiceTestHost', HostSchema);

describe('AuthService', () => {
  let service: AuthService;
  let hostsService: jest.Mocked<HostsService>;
  let jwtService: jest.Mocked<JwtService>;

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
      findByEmailWithPassword: jest.fn(),
      findActiveById: jest.fn(),
    };

    const mockJwtService = {
      signAsync: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: HostsService,
          useValue: mockHostsService,
        },
        {
          provide: JwtService,
          useValue: mockJwtService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
    hostsService = module.get(HostsService);
    jwtService = module.get(JwtService);
  });

  describe('signin', () => {
    const signinDto: SignInDto = {
      email: 'test@example.com',
      password: 'password123',
    };

    it('should return access token and host on successful signin', async () => {
      hostsService.findByEmailWithPassword.mockResolvedValue(mockHost);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      jwtService.signAsync.mockResolvedValue('jwt-token');

      const result = await service.signin(signinDto);

      expect(result).toEqual({
        accessToken: 'jwt-token',
        host: {
          id: '507f1f77bcf86cd799439011',
          email: 'test@example.com',
          displayName: 'Test Host',
          isActive: true,
          createdAt: '2026-07-15T14:00:00.000Z',
        },
      });
    });

    it('should throw UnauthorizedException for unknown email', async () => {
      hostsService.findByEmailWithPassword.mockResolvedValue(null);

      await expect(service.signin(signinDto)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should throw UnauthorizedException without calling bcrypt for a host with no password', async () => {
      (bcrypt.compare as jest.Mock).mockClear();
      mockHost.passwordHash = undefined;
      hostsService.findByEmailWithPassword.mockResolvedValue(mockHost);

      await expect(service.signin(signinDto)).rejects.toThrow(
        new UnauthorizedException('Invalid email or password'),
      );
      expect(bcrypt.compare).not.toHaveBeenCalled();
    });

    it('should throw UnauthorizedException for invalid password', async () => {
      hostsService.findByEmailWithPassword.mockResolvedValue(mockHost);
      (bcrypt.compare as jest.Mock).mockResolvedValue(false);

      await expect(service.signin(signinDto)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should throw UnauthorizedException for deactivated host', async () => {
      mockHost.isActive = false;
      hostsService.findByEmailWithPassword.mockResolvedValue(mockHost);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);

      await expect(service.signin(signinDto)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should create JWT with correct sub claim', async () => {
      hostsService.findByEmailWithPassword.mockResolvedValue(mockHost);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      jwtService.signAsync.mockResolvedValue('jwt-token');

      await service.signin(signinDto);

      expect(jwtService.signAsync.mock.calls).toContainEqual([
        { sub: '507f1f77bcf86cd799439011', sv: 0 },
      ]);
    });

    it('should carry the session version of the host snapshot', async () => {
      mockHost.sessionVersion = 3;
      hostsService.findByEmailWithPassword.mockResolvedValue(mockHost);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      jwtService.signAsync.mockResolvedValue('jwt-token');

      await service.signin(signinDto);

      expect(jwtService.signAsync.mock.calls).toContainEqual([
        { sub: '507f1f77bcf86cd799439011', sv: 3 },
      ]);
    });

    it('issues a token with the pre-link version when the host is linked during bcrypt', async () => {
      // Snapshot read together with the password hash, before bcrypt.
      hostsService.findByEmailWithPassword.mockResolvedValue(mockHost);
      let finishCompare!: (valid: boolean) => void;
      (bcrypt.compare as jest.Mock).mockReturnValue(
        new Promise<boolean>((resolve) => {
          finishCompare = resolve;
        }),
      );
      jwtService.signAsync.mockResolvedValue('jwt-token');

      const pending = service.signin(signinDto);
      await Promise.resolve();

      // The Google link lands while bcrypt is still running.
      const linkedHost = new HostModel({
        _id: mockHost._id,
        email: 'test@example.com',
        isActive: true,
        googleSub: 'sub-1',
        sessionVersion: 1,
      });
      // From now on every host read sees the linked state, so a regression that
      // re-reads the host after bcrypt would pick up sv 1 and fail below.
      hostsService.findByEmailWithPassword.mockResolvedValue(linkedHost);
      hostsService.findActiveById.mockResolvedValue(linkedHost);
      finishCompare(true);
      await pending;

      expect(hostsService.findByEmailWithPassword.mock.calls).toHaveLength(1);
      expect(hostsService.findActiveById.mock.calls).toHaveLength(0);
      const payload = jwtService.signAsync.mock.calls[0][0] as JwtPayload;
      expect(payload.sv).toBe(0);

      const strategy = new JwtStrategy(
        { getOrThrow: () => 'test-secret' } as unknown as ConfigService,
        hostsService,
      );
      await expect(strategy.validate(payload)).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should not expose password hash in response', async () => {
      hostsService.findByEmailWithPassword.mockResolvedValue(mockHost);
      (bcrypt.compare as jest.Mock).mockResolvedValue(true);
      jwtService.signAsync.mockResolvedValue('jwt-token');

      const result = await service.signin(signinDto);

      expect(result.host).not.toHaveProperty('passwordHash');
      expect(JSON.stringify(result)).not.toContain('passwordHash');
    });
  });
});
