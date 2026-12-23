import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import { GuestRegistrationService } from './guest-registration.service';
import { BookingRepository } from '../repositories/booking.repository';
import { BookingMapper } from '../mappers/booking.mapper';
import { BookingAccessService } from './booking-access.service';
import { GuestSlotService } from './guest-slot.service';
import { GuestRegistrationNotifier } from '../../notifications/guest-registration-notifier';
import {
  BookingDocument,
  GuestRegistrationStatus,
} from '../schemas/booking.schema';
import { PublicGuestSubmissionDto } from '../dto/guest.dto';
import { CitizenshipCode } from '../schemas/citizenship-code.enum';
import { PurposeCode } from '../schemas/purpose-code.enum';

describe('Public guest identity precondition', () => {
  const id = new Types.ObjectId();
  const booking = {
    _id: new Types.ObjectId(),
    accommodationName: 'Apartment',
    checkIn: '2030-01-01',
    checkOut: '2030-01-03',
    guestRegistrations: [
      {
        _id: id,
        status: GuestRegistrationStatus.Pending,
        access: { tokenHash: 'hash', expiresAt: new Date('2030-01-01') },
      },
    ],
  } as unknown as BookingDocument;
  const repository = {
    findByGuestToken: jest.fn(),
    updateGuestRegistrationByToken: jest.fn(),
  };
  let service: GuestRegistrationService;
  beforeEach(async () => {
    jest.clearAllMocks();
    repository.findByGuestToken.mockResolvedValue(booking);
    repository.updateGuestRegistrationByToken.mockResolvedValue({
      booking,
      outcome: 'submission',
    });
    const module = await Test.createTestingModule({
      providers: [
        GuestRegistrationService,
        BookingMapper,
        GuestSlotService,
        { provide: BookingRepository, useValue: repository },
        {
          provide: BookingAccessService,
          useValue: { hashToken: () => 'hash' },
        },
        {
          provide: GuestRegistrationNotifier,
          useValue: { notify: () => Promise.resolve() },
        },
      ],
    }).compile();
    service = module.get(GuestRegistrationService);
  });

  it('returns the cookie-authorized slot identity', async () => {
    expect(await service.getRegistration('token')).toMatchObject({
      guestId: id.toString(),
      accommodationName: 'Apartment',
    });
  });

  it('binds the session exchange identity and cookie expiry to the same validated slot', async () => {
    expect(await service.validateToken('invitation-token')).toEqual({
      guestId: id.toString(),
      expiresAt: booking.guestRegistrations[0].access?.expiresAt,
    });
    expect(repository.findByGuestToken).toHaveBeenCalledTimes(1);
  });

  it('rejects a draft for another slot without invoking the atomic write', async () => {
    await expect(
      service.writeRegistration('token', {
        guestId: new Types.ObjectId().toString(),
      } as PublicGuestSubmissionDto),
    ).rejects.toThrow('Registration not found');
    expect(repository.updateGuestRegistrationByToken).not.toHaveBeenCalled();
  });

  it('rejects the prior slot identity when the cookie now authorizes a different guest', async () => {
    const otherSlotId = new Types.ObjectId();
    repository.findByGuestToken.mockResolvedValue({
      ...booking,
      guestRegistrations: [
        { ...booking.guestRegistrations[0], _id: otherSlotId },
      ],
    });
    await expect(
      service.writeRegistration('new-cookie-token', {
        guestId: id.toString(),
      } as PublicGuestSubmissionDto),
    ).rejects.toThrow('Registration not found');
    expect(repository.updateGuestRegistrationByToken).not.toHaveBeenCalled();
  });

  it('preserves the slot and token conditions on an authorized atomic write', async () => {
    await service.writeRegistration('token', dto);
    expect(repository.updateGuestRegistrationByToken).toHaveBeenCalledWith(
      booking._id,
      'hash',
      id,
      expect.objectContaining({ surname: 'Smith' }),
      expect.any(Date),
      undefined,
    );
  });

  const dto: PublicGuestSubmissionDto = {
    guestId: id.toString(),
    surname: 'Smith',
    givenNames: 'Jane',
    dateOfBirth: '1990-01-01',
    citizenshipCode: CitizenshipCode.USA,
    purposeCode: PurposeCode.Tourism,
    documentNumber: '123',
    permanentHomeAddress: 'Home',
    hasPermanentResidenceInCzechRepublic: false,
  };

  it('rejects a draft based on an older save with 409, without writing', async () => {
    await expect(
      service.writeRegistration('token', {
        ...dto,
        expectedUpdatedAt: '2026-01-01T00:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repository.updateGuestRegistrationByToken).not.toHaveBeenCalled();
  });

  it('passes the precondition to the atomic write', async () => {
    await service.writeRegistration('token', {
      ...dto,
      expectedUpdatedAt: null,
    });
    expect(repository.updateGuestRegistrationByToken).toHaveBeenCalledWith(
      booking._id,
      'hash',
      id,
      expect.any(Object),
      expect.any(Date),
      null,
    );
  });

  it('reports a lost write race as 409 while the same slot is still accessible', async () => {
    repository.updateGuestRegistrationByToken.mockResolvedValue(null);
    await expect(
      service.writeRegistration('token', dto),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('surfaces a database failure during the lost-race re-read instead of a 404', async () => {
    const failure = new Error('connection reset');
    repository.updateGuestRegistrationByToken.mockResolvedValue(null);
    repository.findByGuestToken
      .mockResolvedValueOnce(booking)
      .mockRejectedValueOnce(failure);
    await expect(service.writeRegistration('token', dto)).rejects.toBe(failure);
  });

  it('accepts the slot identity in uppercase hex', async () => {
    await service.writeRegistration('token', {
      ...dto,
      guestId: id.toString().toUpperCase(),
    });
    expect(repository.updateGuestRegistrationByToken).toHaveBeenCalledTimes(1);
  });

  it('keeps the uniform 404 when access ended before the write', async () => {
    repository.updateGuestRegistrationByToken.mockResolvedValue(null);
    repository.findByGuestToken
      .mockResolvedValueOnce(booking)
      .mockResolvedValueOnce(null);
    await expect(service.writeRegistration('token', dto)).rejects.toThrow(
      'Registration not found',
    );
  });
});
