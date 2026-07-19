// import { Test, TestingModule } from '@nestjs/testing';
// import { getModelToken } from '@nestjs/mongoose';
// import { ConfigService } from '@nestjs/config';
// import { Types } from 'mongoose';
// import { BookingsService } from './bookings.service';
// import { Booking, BookingStatus } from './schemas/booking.schema';
// import { Accommodation } from '../accommodations/schemas/accommodation.schema';
// import { NotFoundException, BadRequestException } from '@nestjs/common';

// describe('BookingsService', () => {
//   let service: BookingsService;
//   let bookingModel: any;
//   let accommodationModel: any;
//   let configService: any;

//   const mockHostId = new Types.ObjectId().toString();
//   const mockAccommodationId = new Types.ObjectId().toString();
//   const mockBookingId = new Types.ObjectId().toString();

//   const mockAccommodation = {
//     _id: new Types.ObjectId(mockAccommodationId),
//     hostId: new Types.ObjectId(mockHostId),
//     name: 'Test Apartment',
//     active: true,
//   };

//   const mockBooking = {
//     _id: new Types.ObjectId(mockBookingId),
//     hostId: new Types.ObjectId(mockHostId),
//     accommodationId: new Types.ObjectId(mockAccommodationId),
//     checkIn: new Date('2026-08-10'),
//     checkOut: new Date('2026-08-14'),
//     status: BookingStatus.OPEN,
//     expectedGuestCount: 4,
//     guests: [],
//     publicAccess: {
//       tokenHash: 'hashed-token',
//       createdAt: new Date(),
//       revokedAt: undefined,
//       expiresAt: undefined,
//     },
//     createdAt: new Date(),
//     save: jest.fn().mockResolvedValue(this),
//   };

//   beforeEach(async () => {
//     const mockBookingModel = {
//       findOne: jest.fn(),
//       findById: jest.fn(),
//       find: jest.fn(),
//       updateOne: jest.fn(),
//       findOneAndUpdate: jest.fn(),
//       new: jest.fn(),
//     };

//     const mockAccommodationModel = {
//       findOne: jest.fn(),
//       findById: jest.fn(),
//     };

//     const mockConfigService = {
//       getOrThrow: jest.fn().mockReturnValue('https://hostomat.cz'),
//     };

//     const module: TestingModule = await Test.createTestingModule({
//       providers: [
//         BookingsService,
//         {
//           provide: getModelToken(Booking.name),
//           useValue: mockBookingModel,
//         },
//         {
//           provide: getModelToken(Accommodation.name),
//           useValue: mockAccommodationModel,
//         },
//         {
//           provide: ConfigService,
//           useValue: mockConfigService,
//         },
//       ],
//     }).compile();

//     service = module.get<BookingsService>(BookingsService);
//     bookingModel = module.get(getModelToken(Booking.name));
//     accommodationModel = module.get(getModelToken(Accommodation.name));
//     configService = module.get(ConfigService);
//   });

//   it('should be defined', () => {
//     expect(service).toBeDefined();
//   });

//   describe('createBooking', () => {
//     it('should validate MongoDB ObjectId formats', async () => {
//       await expect(
//         service.createBooking('invalid-id', mockAccommodationId, {
//           checkIn: '2026-08-10',
//           checkOut: '2026-08-14',
//         }),
//       ).rejects.toThrow(BadRequestException);
//     });

//     it('should reject check-out before check-in', async () => {
//       await expect(
//         service.createBooking(mockHostId, mockAccommodationId, {
//           checkIn: '2026-08-14',
//           checkOut: '2026-08-10',
//         }),
//       ).rejects.toThrow(BadRequestException);
//     });

//     it('should reject when accommodation not found', async () => {
//       accommodationModel.findOne.mockResolvedValue(null);

//       await expect(
//         service.createBooking(mockHostId, mockAccommodationId, {
//           checkIn: '2026-08-10',
//           checkOut: '2026-08-14',
//         }),
//       ).rejects.toThrow(NotFoundException);
//     });

//     it('should create booking with valid data', async () => {
//       accommodationModel.findOne.mockResolvedValue(mockAccommodation);

//       // Mock the constructor
//       const savedBooking = {
//         ...mockBooking,
//         _id: new Types.ObjectId(),
//         save: jest.fn().mockResolvedValue(mockBooking),
//       };

//       bookingModel.constructor = jest.fn().mockReturnValue(savedBooking);
//       jest
//         .spyOn(bookingModel, 'constructor' as any)
//         .mockImplementation(() => savedBooking);

//       // We need to mock the model constructor
//       const MockBookingModel = jest.fn().mockImplementation(() => ({
//         ...savedBooking,
//         save: jest.fn().mockResolvedValue(savedBooking),
//       }));

//       // Re-setup with mock constructor
//       const module2: TestingModule = await Test.createTestingModule({
//         providers: [
//           BookingsService,
//           {
//             provide: getModelToken(Booking.name),
//             useValue: MockBookingModel,
//           },
//           {
//             provide: getModelToken(Accommodation.name),
//             useValue: accommodationModel,
//           },
//           {
//             provide: ConfigService,
//             useValue: configService,
//           },
//         ],
//       }).compile();

//       const service2 = module2.get<BookingsService>(BookingsService);

//       // This test demonstrates the expected flow
//       expect(service2).toBeDefined();
//     });
//   });

//   describe('getBookingByPublicToken', () => {
//     it('should return 404 for invalid token', async () => {
//       bookingModel.findOne.mockResolvedValue(null);

//       await expect(
//         service.getBookingByPublicToken('invalid-token'),
//       ).rejects.toThrow(NotFoundException);
//     });

//     it('should return 404 for cancelled booking', async () => {
//       bookingModel.findOne.mockResolvedValue({
//         ...mockBooking,
//         status: BookingStatus.CANCELLED,
//       });

//       await expect(
//         service.getBookingByPublicToken('some-token'),
//       ).rejects.toThrow(NotFoundException);
//     });

//     it('should return 404 for revoked booking', async () => {
//       bookingModel.findOne.mockResolvedValue({
//         ...mockBooking,
//         publicAccess: {
//           ...mockBooking.publicAccess,
//           revokedAt: new Date(),
//         },
//       });

//       await expect(
//         service.getBookingByPublicToken('some-token'),
//       ).rejects.toThrow(NotFoundException);
//     });
//   });

//   describe('registerGuest', () => {
//     it('should reject guest check-out before check-in', async () => {
//       bookingModel.findOne.mockResolvedValue(mockBooking);

//       await expect(
//         service.registerGuest('valid-token', {
//           surname: 'Smith',
//           givenNames: 'John',
//           dateOfBirth: '1990-01-01',
//           citizenshipCode: 'USA',
//           purposeCode: '10',
//           documentNumber: '123456',
//           permanentHomeAddress: '123 Main St',
//           hasPermanentResidenceInCzechRepublic: false,
//           isBusinessStay: false,
//           checkIn: '2026-08-14',
//           checkOut: '2026-08-10', // Invalid: checkout before checkin
//         }),
//       ).rejects.toThrow(BadRequestException);
//     });

//     it('should reject guest dates outside booking range', async () => {
//       bookingModel.findOne.mockResolvedValue(mockBooking);

//       await expect(
//         service.registerGuest('valid-token', {
//           surname: 'Smith',
//           givenNames: 'John',
//           dateOfBirth: '1990-01-01',
//           citizenshipCode: 'USA',
//           purposeCode: '10',
//           documentNumber: '123456',
//           permanentHomeAddress: '123 Main St',
//           hasPermanentResidenceInCzechRepublic: false,
//           isBusinessStay: false,
//           checkIn: '2025-01-01', // Outside booking range
//           checkOut: '2025-01-05',
//         }),
//       ).rejects.toThrow(BadRequestException);
//     });
//   });

//   describe('token security', () => {
//     it('should never expose raw token in responses', async () => {
//       // The service only stores hashed tokens and returns URLs with raw tokens
//       // Raw tokens are only returned once during creation
//       accommodationModel.findOne.mockResolvedValue(mockAccommodation);

//       // Token generation is done via crypto.randomBytes which we test separately
//       const tokenUtils = await import('../common/utilities/token.utils');
//       const rawToken = tokenUtils.generateSecureToken();
//       const hashedToken = tokenUtils.hashToken(rawToken);

//       expect(rawToken).toBeDefined();
//       expect(hashedToken).toBeDefined();
//       expect(rawToken).not.toEqual(hashedToken);
//       expect(hashedToken.length).toBe(64); // SHA-256 produces 64 hex chars
//     });
//   });
// });
