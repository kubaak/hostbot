import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { model, Types } from 'mongoose';
import { AuthService } from './auth.service';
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
        { sub: '507f1f77bcf86cd799439011' },
      ]);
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
