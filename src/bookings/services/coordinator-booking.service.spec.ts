import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import { CoordinatorBookingService } from './coordinator-booking.service';
import { BookingRepository } from '../repositories/booking.repository';
import { BookingMapper } from '../mappers/booking.mapper';
import { BookingAccessService } from './booking-access.service';
import { GuestRegistrationStatus } from '../schemas/booking.schema';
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

describe('CoordinatorBookingService.writeGuestRegistration', () => {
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
  const bookingWith = (slot: Partial<GuestRegistration>): BookingDocument =>
    ({
      _id: new Types.ObjectId(),
      coordinatorAccess: { tokenHash: 'hash' },
      leadGuest: { _id: new Types.ObjectId(), status: 'pending' },
      guestRegistrations: [{ _id: guestId, ...slot }],
    }) as unknown as BookingDocument;
  const repository = {
    findByCoordinatorToken: jest.fn(),
    updateGuestRegistrationByCoordinator: jest.fn(),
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

  it('rejects writing over guest-written details without the replace flag', async () => {
    repository.findByCoordinatorToken.mockResolvedValue(
      bookingWith({
        status: GuestRegistrationStatus.Submitted,
        author: RegistrationAuthor.Guest,
      }),
    );

    await expect(
      service.writeGuestRegistration('token', guestId.toString(), dto),
    ).rejects.toThrow(ConflictException);
    expect(
      repository.updateGuestRegistrationByCoordinator,
    ).not.toHaveBeenCalled();
  });

  it('treats a submitted registration without an author as guest-written', async () => {
    repository.findByCoordinatorToken.mockResolvedValue(
      bookingWith({ status: GuestRegistrationStatus.Submitted }),
    );

    await expect(
      service.writeGuestRegistration('token', guestId.toString(), dto),
    ).rejects.toThrow(ConflictException);
  });

  it('replaces guest-written details with the flag and notifies the host', async () => {
    repository.findByCoordinatorToken.mockResolvedValue(
      bookingWith({
        status: GuestRegistrationStatus.Submitted,
        author: RegistrationAuthor.Guest,
      }),
    );
    const written = bookingWith({
      status: GuestRegistrationStatus.Submitted,
      author: RegistrationAuthor.Coordinator,
      details: { ...dto },
    });
    repository.updateGuestRegistrationByCoordinator.mockResolvedValue({
      booking: written,
      outcome: 'correction',
    });

    const result = await service.writeGuestRegistration(
      'token',
      guestId.toString(),
      { ...dto, replaceGuestDetails: true },
    );

    expect(
      repository.updateGuestRegistrationByCoordinator,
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
      expect.objectContaining({ writer: 'coordinator', outcome: 'correction' }),
    );
  });

  it('is a 409 when the write loses a race while access is still valid', async () => {
    repository.findByCoordinatorToken.mockResolvedValue(
      bookingWith({ status: GuestRegistrationStatus.Pending }),
    );
    repository.updateGuestRegistrationByCoordinator.mockResolvedValue(null);

    await expect(
      service.writeGuestRegistration('token', guestId.toString(), dto),
    ).rejects.toThrow(ConflictException);
  });

  it('is a coded 409 when another registration holds the document', async () => {
    repository.findByCoordinatorToken.mockResolvedValue(
      bookingWith({ status: GuestRegistrationStatus.Pending }),
    );
    repository.updateGuestRegistrationByCoordinator.mockResolvedValue(null);
    repository.hasDuplicateDocument.mockResolvedValue(true);

    const error: unknown = await service
      .writeGuestRegistration('token', guestId.toString(), dto)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).getResponse()).toMatchObject({
      code: 'DUPLICATE_DOCUMENT',
    });
    expect(repository.hasDuplicateDocument).toHaveBeenCalledWith(
      expect.any(Types.ObjectId),
      'USA:123456',
      guestId,
    );
  });

  it('is the uniform 404 when access ends before the write', async () => {
    repository.findByCoordinatorToken
      .mockResolvedValueOnce(
        bookingWith({ status: GuestRegistrationStatus.Pending }),
      )
      .mockResolvedValueOnce(null);
    repository.updateGuestRegistrationByCoordinator.mockResolvedValue(null);

    await expect(
      service.writeGuestRegistration('token', guestId.toString(), dto),
    ).rejects.toThrow(NotFoundException);
    expect(notifier.notify).not.toHaveBeenCalled();
  });
});
