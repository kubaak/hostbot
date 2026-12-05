/* eslint-disable @typescript-eslint/unbound-method */
import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { Types } from 'mongoose';
import { AccommodationsController } from './accommodations.controller';
import { AccommodationsService } from './accommodations.service';

describe('AccommodationsController', () => {
  let controller: AccommodationsController;
  let service: jest.Mocked<AccommodationsService>;

  const mockHostId = new Types.ObjectId().toString();
  const mockAccommodationId = new Types.ObjectId().toString();

  const mockResponseDto = {
    id: mockAccommodationId,
    name: 'Test Accommodation',
    address: '123 Main Street',
    timeZone: 'Europe/Prague',
    isActive: true,
    ubyportConfig: {
      accommodationId: '12345',
      accommodationCode: 'ABC123',
      email: 'test@example.com',
    },
    createdAt: '2026-07-14T15:00:00.000Z',
    updatedAt: '2026-07-14T15:00:00.000Z',
  };

  beforeEach(async () => {
    const mockService = {
      create: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AccommodationsController],
      providers: [
        {
          provide: AccommodationsService,
          useValue: mockService,
        },
      ],
    }).compile();

    controller = module.get<AccommodationsController>(AccommodationsController);
    service = module.get(AccommodationsService);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('create', () => {
    it('should create an accommodation', async () => {
      const createDto = {
        name: 'New Accommodation',
        address: '456 Side Street',
        timeZone: 'Europe/Prague',
      };

      service.create.mockResolvedValue(mockResponseDto);

      const result = await controller.create(mockHostId, createDto);

      expect(service.create).toHaveBeenCalledWith(mockHostId, createDto);
      expect(result).toEqual(mockResponseDto);
    });
  });

  describe('findAll', () => {
    it('should return all accommodations for the host', async () => {
      const accommodations = [mockResponseDto];
      service.findAll.mockResolvedValue(accommodations);

      const result = await controller.findAll(mockHostId);

      expect(service.findAll).toHaveBeenCalledWith(mockHostId);
      expect(result).toEqual(accommodations);
    });

    it('should return empty array when no accommodations exist', async () => {
      service.findAll.mockResolvedValue([]);

      const result = await controller.findAll(mockHostId);

      expect(result).toEqual([]);
    });
  });

  describe('findOne', () => {
    it('should return an accommodation by ID', async () => {
      service.findOne.mockResolvedValue(mockResponseDto);

      const result = await controller.findOne(mockHostId, mockAccommodationId);

      expect(service.findOne).toHaveBeenCalledWith(
        mockHostId,
        mockAccommodationId,
      );
      expect(result).toEqual(mockResponseDto);
    });

    it('should throw NotFoundException for invalid accommodation ID', async () => {
      await expect(
        controller.findOne(mockHostId, 'invalid-id'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('should update an accommodation', async () => {
      const updateDto = { name: 'Updated Name' };
      const updatedResponse = { ...mockResponseDto, name: 'Updated Name' };
      service.update.mockResolvedValue(updatedResponse);

      const result = await controller.update(
        mockHostId,
        mockAccommodationId,
        updateDto,
      );

      expect(service.update).toHaveBeenCalledWith(
        mockHostId,
        mockAccommodationId,
        updateDto,
      );
      expect(result).toEqual(updatedResponse);
    });

    it('should throw NotFoundException for invalid accommodation ID', async () => {
      await expect(
        controller.update(mockHostId, 'invalid-id', { name: 'Test' }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('remove', () => {
    it('should delete an accommodation', async () => {
      service.remove.mockResolvedValue(undefined);

      await controller.remove(mockHostId, mockAccommodationId);

      expect(service.remove).toHaveBeenCalledWith(
        mockHostId,
        mockAccommodationId,
      );
    });

    it('should throw NotFoundException for invalid accommodation ID', async () => {
      await expect(controller.remove(mockHostId, 'invalid-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});

describe('AccommodationsController - Authorization', () => {
  let controller: AccommodationsController;
  let service: jest.Mocked<AccommodationsService>;

  const mockOtherHostId = new Types.ObjectId().toString();
  const mockAccommodationId = new Types.ObjectId().toString();

  beforeEach(async () => {
    const mockService = {
      create: jest.fn(),
      findAll: jest.fn(),
      findOne: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AccommodationsController],
      providers: [
        {
          provide: AccommodationsService,
          useValue: mockService,
        },
      ],
    }).compile();

    controller = module.get<AccommodationsController>(AccommodationsController);
    service = module.get(AccommodationsService);
  });

  describe('host isolation', () => {
    it('should use hostId from decorator for findOne', async () => {
      service.findOne.mockRejectedValue(
        new NotFoundException('Accommodation not found'),
      );

      await expect(
        controller.findOne(mockOtherHostId, mockAccommodationId),
      ).rejects.toThrow(NotFoundException);

      expect(service.findOne).toHaveBeenCalledWith(
        mockOtherHostId,
        mockAccommodationId,
      );
    });

    it('should use hostId from decorator for update', async () => {
      service.update.mockRejectedValue(
        new NotFoundException('Accommodation not found'),
      );

      await expect(
        controller.update(mockOtherHostId, mockAccommodationId, {
          name: 'Test',
        }),
      ).rejects.toThrow(NotFoundException);

      expect(service.update).toHaveBeenCalledWith(
        mockOtherHostId,
        mockAccommodationId,
        { name: 'Test' },
      );
    });

    it('should use hostId from decorator for remove', async () => {
      service.remove.mockRejectedValue(
        new NotFoundException('Accommodation not found'),
      );

      await expect(
        controller.remove(mockOtherHostId, mockAccommodationId),
      ).rejects.toThrow(NotFoundException);

      expect(service.remove).toHaveBeenCalledWith(
        mockOtherHostId,
        mockAccommodationId,
      );
    });
  });
});
