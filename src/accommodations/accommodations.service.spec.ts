import { Test, TestingModule } from '@nestjs/testing';
import { getModelToken } from '@nestjs/mongoose';
import { Types } from 'mongoose';
import { NotFoundException } from '@nestjs/common';
import { AccommodationsService } from './accommodations.service';
import { Accommodation } from './schemas/accommodation.schema';

interface MockModel extends jest.Mock {
  find: jest.Mock;
  findOne: jest.Mock;
  findOneAndUpdate: jest.Mock;
  updateOne: jest.Mock;
}

describe('AccommodationsService', () => {
  let service: AccommodationsService;

  const mockHostId = new Types.ObjectId().toString();
  const mockAccommodationId = new Types.ObjectId().toString();

  const createMockDocument = (
    overrides?: Partial<{
      _id: Types.ObjectId;
      hostId: Types.ObjectId;
      name: string;
      address?: string;
      timeZone: string;
      isActive: boolean;
      ubyportConfig?: {
        accommodationId: string;
        accommodationCode: string;
        email: string;
      };
      createdAt: Date;
      updatedAt: Date;
    }>,
  ) => ({
    _id: new Types.ObjectId(mockAccommodationId),
    hostId: new Types.ObjectId(mockHostId),
    name: 'Test Accommodation',
    address: '123 Main Street',
    timeZone: 'Europe/Prague',
    isActive: true,
    ubyportConfig: {
      accommodationId: '12345',
      accommodationCode: 'ABC123',
      email: 'test@example.com',
    },
    createdAt: new Date('2026-07-14T15:00:00.000Z'),
    updatedAt: new Date('2026-07-14T15:00:00.000Z'),
    ...overrides,
  });

  beforeEach(async () => {
    const mockModel: Partial<MockModel> = {
      find: jest.fn(),
      findOne: jest.fn(),
      findOneAndUpdate: jest.fn(),
      updateOne: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AccommodationsService,
        {
          provide: getModelToken(Accommodation.name),
          useValue: mockModel,
        },
      ],
    }).compile();

    service = module.get<AccommodationsService>(AccommodationsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('create', () => {
    it('should create an accommodation with authenticated hostId', async () => {
      const createDto = {
        name: 'New Accommodation',
        address: '456 Side Street',
        timeZone: 'Europe/Prague',
        ubyportConfig: {
          accommodationId: '67890',
          accommodationCode: 'XYZ789',
          email: 'new@example.com',
        },
      };

      const savedDoc = createMockDocument({
        name: createDto.name,
        address: createDto.address,
        ubyportConfig: createDto.ubyportConfig,
      });

      let capturedHostId: unknown;
      let capturedIsActive: unknown;
      const mockSave = jest.fn().mockResolvedValue(savedDoc);
      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: jest.fn(),
        findOneAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };

      const TestModel = function (
        this: {
          save: jest.Mock;
          hostId: unknown;
          isActive: unknown;
          name: string;
        },
        data: Record<string, unknown>,
      ) {
        capturedHostId = data.hostId;
        capturedIsActive = data.isActive;
        this.hostId = data.hostId;
        this.isActive = data.isActive;
        this.name = data.name as string;
        this.save = mockSave;
      };
      (TestModel as unknown as MockModel).find = mockModel.find as jest.Mock;
      (TestModel as unknown as MockModel).findOne =
        mockModel.findOne as jest.Mock;
      (TestModel as unknown as MockModel).findOneAndUpdate =
        mockModel.findOneAndUpdate as jest.Mock;
      (TestModel as unknown as MockModel).updateOne =
        mockModel.updateOne as jest.Mock;

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: TestModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      const result = await testService.create(mockHostId, createDto);

      expect(result).toBeDefined();
      expect(result.id).toBe(mockAccommodationId);
      expect(result.name).toBe(createDto.name);
      expect(result.isActive).toBe(true);
      expect((capturedHostId as Types.ObjectId).toString()).toBe(mockHostId);
      expect(capturedIsActive).toBe(true);
    });

    it('should map document to response DTO', async () => {
      const createDto = {
        name: 'Test Accommodation',
        address: '123 Test St',
        timeZone: 'Europe/Prague',
        ubyportConfig: {
          accommodationId: '12345',
          accommodationCode: 'ABC123',
          email: 'test@example.com',
        },
      };

      const savedDoc = createMockDocument({
        name: createDto.name,
        address: createDto.address,
        ubyportConfig: createDto.ubyportConfig,
      });

      const mockSave = jest.fn().mockResolvedValue(savedDoc);
      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: jest.fn(),
        findOneAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };

      const TestModel = function (
        this: { save: jest.Mock },
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        _data: Record<string, unknown>,
      ): void {
        this.save = mockSave;
      };
      (TestModel as unknown as MockModel).find = mockModel.find as jest.Mock;
      (TestModel as unknown as MockModel).findOne =
        mockModel.findOne as jest.Mock;
      (TestModel as unknown as MockModel).findOneAndUpdate =
        mockModel.findOneAndUpdate as jest.Mock;
      (TestModel as unknown as MockModel).updateOne =
        mockModel.updateOne as jest.Mock;

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: TestModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      const result = await testService.create(mockHostId, createDto);

      expect(result.id).toBeDefined();
      expect(result.name).toBe(createDto.name);
      expect(result.address).toBe(createDto.address);
      expect(result.isActive).toBe(true);
      expect(result.ubyportConfig).toBeDefined();
      expect(result.ubyportConfig?.accommodationId).toBe('12345');
      expect(result.createdAt).toBeDefined();
      expect(result.updatedAt).toBeDefined();
    });
  });

  describe('findAll', () => {
    it('should filter by authenticated hostId', async () => {
      const mockDocs = [
        createMockDocument({ name: 'A Accommodation' }),
        createMockDocument({ name: 'B Accommodation' }),
      ];

      const mockFind = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockDocs),
        }),
      });

      const mockModel: Partial<MockModel> = {
        find: mockFind,
        findOne: jest.fn(),
        findOneAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await testService.findAll(mockHostId);

      expect(mockFind).toHaveBeenCalled();
      const findCall = mockFind.mock.calls[0] as Array<{
        hostId: { toString: () => string };
      }>;
      expect(findCall[0].hostId.toString()).toBe(mockHostId);
    });

    it('should filter by isActive: true', async () => {
      const mockDocs = [createMockDocument()];
      const mockFind = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockDocs),
        }),
      });

      const mockModel: Partial<MockModel> = {
        find: mockFind,
        findOne: jest.fn(),
        findOneAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await testService.findAll(mockHostId);

      const findCall = mockFind.mock.calls[0] as Array<{ isActive: boolean }>;
      expect(findCall[0].isActive).toBe(true);
    });

    it('should sort by name ascending', async () => {
      const mockDocs = [
        createMockDocument({ name: 'Alpha' }),
        createMockDocument({ name: 'Beta' }),
      ];

      const mockSort = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue(mockDocs),
      });
      const mockFind = jest.fn().mockReturnValue({
        sort: mockSort,
      });

      const mockModel: Partial<MockModel> = {
        find: mockFind,
        findOne: jest.fn(),
        findOneAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await testService.findAll(mockHostId);

      expect(mockSort).toHaveBeenCalledWith({ name: 1 });
    });

    it('should map all documents to response DTOs', async () => {
      const mockDocs = [
        createMockDocument({ name: 'First Accommodation' }),
        createMockDocument({ name: 'Second Accommodation' }),
      ];

      const mockFind = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue(mockDocs),
        }),
      });

      const mockModel: Partial<MockModel> = {
        find: mockFind,
        findOne: jest.fn(),
        findOneAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      const result = await testService.findAll(mockHostId);

      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('First Accommodation');
      expect(result[1].name).toBe('Second Accommodation');
    });

    it('should return empty array when no accommodations exist', async () => {
      const mockFind = jest.fn().mockReturnValue({
        sort: jest.fn().mockReturnValue({
          exec: jest.fn().mockResolvedValue([]),
        }),
      });

      const mockModel: Partial<MockModel> = {
        find: mockFind,
        findOne: jest.fn(),
        findOneAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      const result = await testService.findAll(mockHostId);

      expect(result).toEqual([]);
    });
  });

  describe('findOne', () => {
    it('should query by accommodation ID, host ID, and active status', async () => {
      const mockDoc = createMockDocument();
      const mockFindOne = jest
        .fn()
        .mockReturnValue({ exec: jest.fn().mockResolvedValue(mockDoc) });

      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: mockFindOne,
        findOneAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await testService.findOne(mockHostId, mockAccommodationId);

      expect(mockFindOne).toHaveBeenCalledWith({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        _id: expect.any(Types.ObjectId),
        hostId: new Types.ObjectId(mockHostId),
        isActive: true,
      });
    });

    it('should throw NotFoundException for invalid accommodation ID', async () => {
      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: jest.fn(),
        findOneAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await expect(
        testService.findOne(mockHostId, 'invalid-id'),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw NotFoundException when no owned active accommodation exists', async () => {
      const mockFindOne = jest
        .fn()
        .mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });

      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: mockFindOne,
        findOneAndUpdate: jest.fn(),
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await expect(
        testService.findOne(mockHostId, mockAccommodationId),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    it('should scope update by accommodation ID and host ID', async () => {
      const updateDto = { name: 'Updated Name' };
      const updatedDoc = createMockDocument({ name: 'Updated Name' });
      const mockFindOneAndUpdate = jest
        .fn()
        .mockReturnValue({ exec: jest.fn().mockResolvedValue(updatedDoc) });

      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: jest.fn(),
        findOneAndUpdate: mockFindOneAndUpdate,
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await testService.update(mockHostId, mockAccommodationId, updateDto);

      expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
        {
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          _id: expect.any(Types.ObjectId),
          hostId: new Types.ObjectId(mockHostId),
          isActive: true,
        },

        expect.any(Object),
        { returnDocument: 'after', runValidators: true },
      );
    });

    it('should use runValidators: true', async () => {
      const updateDto = { name: 'Updated Name' };
      const updatedDoc = createMockDocument();
      const mockFindOneAndUpdate = jest
        .fn()
        .mockReturnValue({ exec: jest.fn().mockResolvedValue(updatedDoc) });

      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: jest.fn(),
        findOneAndUpdate: mockFindOneAndUpdate,
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await testService.update(mockHostId, mockAccommodationId, updateDto);

      expect(mockFindOneAndUpdate).toHaveBeenCalledWith(
        expect.any(Object),
        expect.any(Object),
        { returnDocument: 'after', runValidators: true },
      );
    });

    it('should return mapped updated document', async () => {
      const updateDto = { name: 'Updated Name' };
      const updatedDoc = createMockDocument({ name: 'Updated Name' });
      const mockFindOneAndUpdate = jest
        .fn()
        .mockReturnValue({ exec: jest.fn().mockResolvedValue(updatedDoc) });

      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: jest.fn(),
        findOneAndUpdate: mockFindOneAndUpdate,
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      const result = await testService.update(
        mockHostId,
        mockAccommodationId,
        updateDto,
      );

      expect(result.name).toBe('Updated Name');
    });

    it('should throw NotFoundException when no matching accommodation exists', async () => {
      const updateDto = { name: 'Updated Name' };
      const mockFindOneAndUpdate = jest
        .fn()
        .mockReturnValue({ exec: jest.fn().mockResolvedValue(null) });

      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: jest.fn(),
        findOneAndUpdate: mockFindOneAndUpdate,
        updateOne: jest.fn(),
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await expect(
        testService.update(mockHostId, mockAccommodationId, updateDto),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('remove', () => {
    it('should perform a soft delete by setting isActive to false', async () => {
      const mockUpdateOne = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ matchedCount: 1 }),
      });

      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: jest.fn(),
        findOneAndUpdate: jest.fn(),
        updateOne: mockUpdateOne,
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await testService.remove(mockHostId, mockAccommodationId);

      expect(mockUpdateOne).toHaveBeenCalledWith(
        {
          // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
          _id: expect.any(Types.ObjectId),
          hostId: new Types.ObjectId(mockHostId),
          isActive: true,
        },
        { $set: { isActive: false } },
      );
    });

    it('should scope the operation by accommodation ID and host ID', async () => {
      const mockUpdateOne = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ matchedCount: 1 }),
      });

      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: jest.fn(),
        findOneAndUpdate: jest.fn(),
        updateOne: mockUpdateOne,
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await testService.remove(mockHostId, mockAccommodationId);

      const updateCall = mockUpdateOne.mock.calls[0] as unknown as Array<{
        _id: unknown;
        hostId: { toString: () => string };
        isActive: boolean;
      }>;
      expect(updateCall[0]._id).toBeDefined();
      expect(updateCall[0].hostId.toString()).toBe(mockHostId);
      expect(updateCall[0].isActive).toBe(true);
    });

    it('should throw NotFoundException when no matching active accommodation exists', async () => {
      const mockUpdateOne = jest.fn().mockReturnValue({
        exec: jest.fn().mockResolvedValue({ matchedCount: 0 }),
      });

      const mockModel: Partial<MockModel> = {
        find: jest.fn(),
        findOne: jest.fn(),
        findOneAndUpdate: jest.fn(),
        updateOne: mockUpdateOne,
      };

      const testModule: TestingModule = await Test.createTestingModule({
        providers: [
          AccommodationsService,
          {
            provide: getModelToken(Accommodation.name),
            useValue: mockModel,
          },
        ],
      }).compile();

      const testService = testModule.get<AccommodationsService>(
        AccommodationsService,
      );
      await expect(
        testService.remove(mockHostId, mockAccommodationId),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
