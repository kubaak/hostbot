import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import { CoordinatorBookingService } from './coordinator-booking.service';
import { BookingRepository } from '../repositories/booking.repository';
import { BookingMapper } from '../mappers/booking.mapper';
import { BookingAccessService } from './booking-access.service';
import type {
  BookingDocument,
  GuestRegistration,
} from '../schemas/booking.schema';
import { CitizenshipCode } from '../schemas/citizenship-code.enum';
import { PurposeCode } from '../schemas/purpose-code.enum';
import { RegistrationAuthor } from '../schemas/registration-author.enum';
import { GuestSlotService } from './guest-slot.service';
import { GuestRegistrationNotifier } from '../../notifications/guest-registration-notifier';

describe('CoordinatorBookingService.validateToken', () => {
  const bookingId = new Types.ObjectId();
  const expiresAt = new Date('2030-01-01T00:00:00.000Z');
  const booking = {
    _id: bookingId,
    coordinatorAccess: { tokenHash: 'hash', expiresAt },
    guestRegistrations: [{ _id: new Types.ObjectId() }],
  } as unknown as BookingDocument;
  const repository = { findByCoordinatorToken: jest.fn() };
  let service: CoordinatorBookingService;

  beforeEach(async () => {
    jest.clearAllMocks();
    repository.findByCoordinatorToken.mockResolvedValue(booking);
    const module = await Test.createTestingModule({
      providers: [
        CoordinatorBookingService,
        { provide: BookingMapper, useValue: {} },
        { provide: BookingRepository, useValue: repository },
        {
          provide: BookingAccessService,
          useValue: { hashToken: () => 'hash' },
        },
        { provide: GuestSlotService, useValue: {} },
        { provide: GuestRegistrationNotifier, useValue: {} },
      ],
    }).compile();
    service = module.get(CoordinatorBookingService);
  });

  it('returns the authorized booking ID as a string and the coordinator access expiry', async () => {
    const result = await service.validateToken('invitation-token');

    expect(result).toEqual({ bookingId: bookingId.toString(), expiresAt });
    expect(typeof result.bookingId).toBe('string');
    expect(repository.findByCoordinatorToken).toHaveBeenCalledTimes(1);
    expect(repository.findByCoordinatorToken).toHaveBeenCalledWith(
      'hash',
      expect.any(Date),
    );
  });

  it('rejects a token without active access with the uniform 404', async () => {
    repository.findByCoordinatorToken.mockResolvedValue(null);

    await expect(service.validateToken('stale-token')).rejects.toThrow(
      NotFoundException,
    );
  });
});

describe('CoordinatorBookingService guest registration writes', () => {
  const guestId = new Types.ObjectId();
  const dto = {
    surname: 'Smith',
    givenNames: 'John',
    dateOfBirth: '1988-05-12',
    citizenshipCode: CitizenshipCode.USA,
    purposeCode: PurposeCode.Tourism,
    documentNumber: '123456',
    permanentHomeAddress: '123 Main St',
    hasPermanentResidenceInCzechRepublic: false,
  };
  const savedAt = new Date('2029-12-01T00:00:00.000Z');
  const registration = (
    overrides: Partial<GuestRegistration> = {},
  ): GuestRegistration => ({
    _id: guestId,
    details: { ...dto, documentKey: 'USA:999' },
    author: RegistrationAuthor.Coordinator,
    submittedAt: savedAt,
    updatedAt: savedAt,
    ...overrides,
  });
  const bookingWith = (
    registrations: GuestRegistration[],
    guestCount = registrations.length + 1,
  ): BookingDocument =>
    ({
      _id: new Types.ObjectId(),
      coordinatorAccess: { tokenHash: 'hash' },
      leadGuest: { _id: new Types.ObjectId(), status: 'pending' },
      guestCount,
      guestRegistrations: registrations,
    }) as unknown as BookingDocument;
  const repository = {
    findByCoordinatorToken: jest.fn(),
    addGuestRegistrationByCoordinator: jest.fn(),
    correctGuestRegistrationByCoordinator: jest.fn(),
    hasDuplicateDocument: jest.fn(),
  };
  const notifier = { notify: jest.fn() };
  let service: CoordinatorBookingService;

  beforeEach(async () => {
    jest.clearAllMocks();
    notifier.notify.mockResolvedValue(undefined);
    repository.hasDuplicateDocument.mockResolvedValue(false);
    const module = await Test.createTestingModule({
      providers: [
        CoordinatorBookingService,
        BookingMapper,
        GuestSlotService,
        { provide: BookingRepository, useValue: repository },
        {
          provide: BookingAccessService,
          useValue: { hashToken: () => 'hash' },
        },
        { provide: GuestRegistrationNotifier, useValue: notifier },
      ],
    }).compile();
    service = module.get(CoordinatorBookingService);
  });

  const codeOf = (error: unknown): unknown =>
    error instanceof ConflictException
      ? (error.getResponse() as { code?: string }).code
      : undefined;

  describe('addGuestRegistration', () => {
    it('adds a registration authored by the coordinator and notifies the host', async () => {
      repository.findByCoordinatorToken.mockResolvedValue(bookingWith([], 2));
      const added = registration({
        details: { ...dto, documentKey: 'USA:123456' },
      });
      repository.addGuestRegistrationByCoordinator.mockResolvedValue({
        booking: bookingWith([added]),
        guestId,
      });

      const result = await service.addGuestRegistration('token', dto);

      expect(repository.addGuestRegistrationByCoordinator).toHaveBeenCalledWith(
        'hash',
        expect.objectContaining({
          surname: 'Smith',
          documentKey: 'USA:123456',
        }),
        expect.any(Date),
      );
      expect(result).toMatchObject({
        id: guestId.toString(),
        author: RegistrationAuthor.Coordinator,
      });
      expect(notifier.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          guestId,
          writer: 'coordinator',
          outcome: 'submission',
        }),
      );
    });

    it('is a BOOKING_FULL 409 when the guest count is reached', async () => {
      repository.findByCoordinatorToken.mockResolvedValue(
        bookingWith([registration()]),
      );
      repository.addGuestRegistrationByCoordinator.mockResolvedValue(null);

      const error = await service
        .addGuestRegistration('token', dto)
        .catch((caught: unknown) => caught);

      expect(codeOf(error)).toBe('BOOKING_FULL');
    });

    it('is a DUPLICATE_DOCUMENT 409 when the booking holds the document', async () => {
      repository.findByCoordinatorToken.mockResolvedValue(bookingWith([], 2));
      repository.addGuestRegistrationByCoordinator.mockResolvedValue(null);
      repository.hasDuplicateDocument.mockResolvedValue(true);

      const error = await service
        .addGuestRegistration('token', dto)
        .catch((caught: unknown) => caught);

      expect(codeOf(error)).toBe('DUPLICATE_DOCUMENT');
      expect(repository.hasDuplicateDocument).toHaveBeenCalledWith(
        expect.any(Types.ObjectId),
        'USA:123456',
        undefined,
      );
    });

    it('is the uniform 404 when access ends before the write', async () => {
      repository.findByCoordinatorToken
        .mockResolvedValueOnce(bookingWith([], 2))
        .mockResolvedValueOnce(null);
      repository.addGuestRegistrationByCoordinator.mockResolvedValue(null);

      await expect(service.addGuestRegistration('token', dto)).rejects.toThrow(
        NotFoundException,
      );
      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });

  describe('correctGuestRegistration', () => {
    it('rejects writing over guest-written details without the replace flag', async () => {
      repository.findByCoordinatorToken.mockResolvedValue(
        bookingWith([registration({ author: RegistrationAuthor.Guest })]),
      );

      await expect(
        service.correctGuestRegistration('token', guestId.toString(), dto),
      ).rejects.toThrow(ConflictException);
      expect(
        repository.correctGuestRegistrationByCoordinator,
      ).not.toHaveBeenCalled();
    });

    it('replaces guest-written details with the flag and notifies the host', async () => {
      repository.findByCoordinatorToken.mockResolvedValue(
        bookingWith([registration({ author: RegistrationAuthor.Guest })]),
      );
      repository.correctGuestRegistrationByCoordinator.mockResolvedValue(
        bookingWith([registration()]),
      );

      const result = await service.correctGuestRegistration(
        'token',
        guestId.toString(),
        { ...dto, replaceGuestDetails: true },
      );

      expect(
        repository.correctGuestRegistrationByCoordinator,
      ).toHaveBeenCalledWith(
        'hash',
        guestId,
        expect.objectContaining({ surname: 'Smith' }),
        expect.any(Date),
        undefined,
        true,
      );
      expect(result.author).toBe(RegistrationAuthor.Coordinator);
      expect(notifier.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          writer: 'coordinator',
          outcome: 'correction',
        }),
      );
    });

    it('passes the expectedUpdatedAt precondition on to the atomic write', async () => {
      repository.findByCoordinatorToken.mockResolvedValue(
        bookingWith([registration()]),
      );
      repository.correctGuestRegistrationByCoordinator.mockResolvedValue(
        bookingWith([registration()]),
      );

      await service.correctGuestRegistration('token', guestId.toString(), {
        ...dto,
        expectedUpdatedAt: savedAt.toISOString(),
      });

      expect(
        repository.correctGuestRegistrationByCoordinator,
      ).toHaveBeenCalledWith(
        'hash',
        guestId,
        expect.anything(),
        expect.any(Date),
        savedAt,
        false,
      );
    });

    it('is the uniform 404 for an unknown or released registration', async () => {
      repository.findByCoordinatorToken.mockResolvedValue(bookingWith([]));

      await expect(
        service.correctGuestRegistration('token', guestId.toString(), dto),
      ).rejects.toThrow(NotFoundException);
    });

    it('is a 409 when the write loses a race while access is still valid', async () => {
      repository.findByCoordinatorToken.mockResolvedValue(
        bookingWith([registration()]),
      );
      repository.correctGuestRegistrationByCoordinator.mockResolvedValue(null);

      const error = await service
        .correctGuestRegistration('token', guestId.toString(), dto)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ConflictException);
      expect(codeOf(error)).toBeUndefined();
    });

    it('is a coded 409 when another registration holds the document', async () => {
      repository.findByCoordinatorToken.mockResolvedValue(
        bookingWith([registration()]),
      );
      repository.correctGuestRegistrationByCoordinator.mockResolvedValue(null);
      repository.hasDuplicateDocument.mockResolvedValue(true);

      const error = await service
        .correctGuestRegistration('token', guestId.toString(), dto)
        .catch((caught: unknown) => caught);

      expect(codeOf(error)).toBe('DUPLICATE_DOCUMENT');
      expect(repository.hasDuplicateDocument).toHaveBeenCalledWith(
        expect.any(Types.ObjectId),
        'USA:123456',
        guestId,
      );
    });

    it('is the uniform 404 when the registration is released before the write', async () => {
      repository.findByCoordinatorToken
        .mockResolvedValueOnce(bookingWith([registration()]))
        .mockResolvedValueOnce(bookingWith([], 2));
      repository.correctGuestRegistrationByCoordinator.mockResolvedValue(null);

      await expect(
        service.correctGuestRegistration('token', guestId.toString(), dto),
      ).rejects.toThrow(NotFoundException);
    });

    it('is the uniform 404 when access ends before the write', async () => {
      repository.findByCoordinatorToken
        .mockResolvedValueOnce(bookingWith([registration()]))
        .mockResolvedValueOnce(null);
      repository.correctGuestRegistrationByCoordinator.mockResolvedValue(null);

      await expect(
        service.correctGuestRegistration('token', guestId.toString(), dto),
      ).rejects.toThrow(NotFoundException);
      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });
});
