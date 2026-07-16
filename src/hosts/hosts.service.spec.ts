import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { ConflictException } from '@nestjs/common';
import { MongoServerError } from 'mongodb';
import { HostsService } from './hosts.service';
import { Host } from './schemas/host.schema';
import { SignUpDto } from '../auth/dto/signup.dto';

type MockHostModel = {
  create: jest.Mock;
  findOne: jest.Mock;
  findById: jest.Mock;
  exists: jest.Mock;
};

describe('HostsService', () => {
  let service: HostsService;
  let mockHostModel: MockHostModel;

  const mockHost = {
    _id: { toString: () => '507f1f77bcf86cd799439011' },
    email: 'test@example.com',
    displayName: 'Test Host',
    passwordHash: '$2b$12$hashedpassword',
    isActive: true,
    createdAt: new Date('2026-07-15T14:00:00.000Z'),
    updatedAt: new Date('2026-07-15T14:00:00.000Z'),
  };

  beforeEach(async () => {
    mockHostModel = {
      create: jest.fn(),
      findOne: jest.fn(),
      findById: jest.fn(),
      exists: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        HostsService,
        {
          provide: getModelToken(Host.name),
          useValue: mockHostModel,
        },
      ],
    }).compile();

    service = module.get<HostsService>(HostsService);
  });

  describe('signup', () => {
    beforeEach(() => {
      mockHostModel.exists.mockResolvedValue(null);
    });

    it('should normalize email to lowercase', async () => {
      const SignUpDto: SignUpDto = {
        email: '  TEST@EXAMPLE.COM  ',
        password: 'password123',
        displayName: 'Test Host',
      };

      mockHostModel.create.mockResolvedValue(mockHost);

      await service.signup(SignUpDto);

      expect(mockHostModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'test@example.com',
        }),
      );
    });

    it('should hash the password', async () => {
      const SignUpDto: SignUpDto = {
        email: 'test@example.com',
        password: 'password123',
      };

      mockHostModel.create.mockResolvedValue(mockHost);

      await service.signup(SignUpDto);

      const createCall = (
        mockHostModel.create.mock.calls as unknown[][]
      )[0][0] as {
        passwordHash: string;
      };
      expect(createCall.passwordHash).not.toBe('password123');
      expect(createCall.passwordHash).toMatch(/^\$2[ab]\$/);
    });

    it('should handle MongoDB duplicate error code 11000', async () => {
      const SignUpDto: SignUpDto = {
        email: 'existing@example.com',
        password: 'password123',
      };

      const duplicateError = Object.assign(new Error('Duplicate key'), {
        code: 11000,
      }) as MongoServerError;
      mockHostModel.exists.mockResolvedValue({ _id: 'some-id' });
      mockHostModel.create.mockRejectedValue(duplicateError);

      await expect(service.signup(SignUpDto)).rejects.toThrow(
        ConflictException,
      );
    });

    it('should propagate an error when creating the host fails', async () => {
      mockHostModel.create.mockRejectedValue(new Error('Database error'));

      await expect(
        service.signup({
          email: 'test@example.com',
          password: 'password123',
        }),
      ).rejects.toThrow('Database error');
    });
  });

  describe('findByEmailWithPassword', () => {
    it('should return host with passwordHash when found', async () => {
      mockHostModel.findOne.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockHost),
        }),
      });

      const result = await service.findByEmailWithPassword('test@example.com');

      expect(result).toEqual(mockHost);
      expect(mockHostModel.findOne).toHaveBeenCalledWith({
        email: 'test@example.com',
      });
    });

    it('should normalize email before searching', async () => {
      mockHostModel.findOne.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });

      await service.findByEmailWithPassword('  TEST@EXAMPLE.COM  ');

      expect(mockHostModel.findOne).toHaveBeenCalledWith({
        email: 'test@example.com',
      });
    });

    it('should return null for non-existent email', async () => {
      mockHostModel.findOne.mockReturnValue({
        select: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(null),
        }),
      });

      const result = await service.findByEmailWithPassword(
        'nonexistent@example.com',
      );

      expect(result).toBeNull();
    });
  });

  describe('findActiveById', () => {
    it('should return host when found and active', async () => {
      mockHostModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockHost),
      });

      const result = await service.findActiveById('507f1f77bcf86cd799439011');

      expect(result).toEqual(mockHost);
      expect(mockHostModel.findOne).toHaveBeenCalledWith({
        _id: expect.anything() as unknown,
        isActive: true,
      });
    });

    it('should return null for invalid ObjectId', async () => {
      const result = await service.findActiveById('invalid-id');

      expect(result).toBeNull();
      expect(mockHostModel.findOne).not.toHaveBeenCalled();
    });

    it('should return null when host is not found', async () => {
      mockHostModel.findOne.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      const result = await service.findActiveById('507f1f77bcf86cd799439011');

      expect(result).toBeNull();
    });
  });

  describe('getResponseById', () => {
    it('should return HostResponseDto when host found', async () => {
      mockHostModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockHost),
      });

      const result = await service.getResponseById('507f1f77bcf86cd799439011');

      expect(result).toEqual({
        id: '507f1f77bcf86cd799439011',
        email: 'test@example.com',
        displayName: 'Test Host',
        isActive: true,
        createdAt: '2026-07-15T14:00:00.000Z',
      });
    });

    it('should throw NotFoundException for invalid ObjectId', async () => {
      await expect(service.getResponseById('invalid-id')).rejects.toThrow();
    });

    it('should throw NotFoundException when host not found', async () => {
      mockHostModel.findById.mockReturnValue({
        exec: jest.fn().mockResolvedValue(null),
      });

      await expect(
        service.getResponseById('507f1f77bcf86cd799439011'),
      ).rejects.toThrow();
    });
  });
});
