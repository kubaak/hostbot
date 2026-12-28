import { ConflictException, NotFoundException } from '@nestjs/common';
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
import type { NewGuestSubmissionDto } from '../dto/guest.dto';
import { CitizenshipCode } from '../schemas/citizenship-code.enum';
import { PurposeCode } from '../schemas/purpose-code.enum';
import { RegistrationAuthor } from '../schemas/registration-author.enum';

const dto: NewGuestSubmissionDto = {
  surname: 'Smith',
  givenNames: 'Jane',
  dateOfBirth: '1990-01-01',
  citizenshipCode: CitizenshipCode.USA,
  purposeCode: PurposeCode.Tourism,
  documentNumber: '123',
  permanentHomeAddress: 'Home',
  hasPermanentResidenceInCzechRepublic: false,
};

function codeOf(error: unknown): unknown {
  return error instanceof ConflictException
    ? (error.getResponse() as { code?: string }).code
    : undefined;
}

describe('GuestRegistrationService', () => {
  const expiresAt = new Date('2030-01-01');
  const firstId = new Types.ObjectId();
  const secondId = new Types.ObjectId();
  const bookingId = new Types.ObjectId();

  const linkBooking = (statuses: GuestRegistrationStatus[]): BookingDocument =>
    ({
      _id: bookingId,
      accommodationName: 'Apartment',
      checkIn: '2030-01-01',
      checkOut: '2030-01-05',
      guestLinkAccess: { expiresAt },
      guestRegistrations: statuses.map((status, index) => ({
        _id: [firstId, secondId][index],
        status,
      })),
    }) as unknown as BookingDocument;

  const writtenBooking = (guestId: Types.ObjectId): BookingDocument =>
    ({
      _id: bookingId,
      guestRegistrations: [
        {
          _id: guestId,
          status: GuestRegistrationStatus.Submitted,
          author: RegistrationAuthor.Guest,
          details: { ...dto, documentKey: 'USA:123' },
          updatedAt: new Date('2029-12-01T00:00:00.000Z'),
        },
      ],
    }) as unknown as BookingDocument;

  const repository = {
    findByGuestLinkToken: jest.fn(),
    submitGuestRegistration: jest.fn(),
    hasDuplicateDocument: jest.fn(),
  };
  const notifier = { notify: jest.fn() };
  let service: GuestRegistrationService;

  beforeEach(async () => {
    jest.clearAllMocks();
    notifier.notify.mockResolvedValue(undefined);
    repository.hasDuplicateDocument.mockResolvedValue(false);

    const module = await Test.createTestingModule({
      providers: [
        GuestRegistrationService,
        BookingMapper,
        GuestSlotService,
        BookingAccessService,
        { provide: BookingRepository, useValue: repository },
        { provide: GuestRegistrationNotifier, useValue: notifier },
      ],
    }).compile();
    service = module.get(GuestRegistrationService);
  });

  const access = new BookingAccessService();

  describe('validateGuestLink', () => {
    it('returns the booking and the link expiry for the cookie', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(
        linkBooking([GuestRegistrationStatus.Pending]),
      );

      expect(await service.validateGuestLink('link')).toEqual({
        bookingId: bookingId.toString(),
        expiresAt,
      });
      expect(repository.findByGuestLinkToken).toHaveBeenCalledWith(
        access.hashToken('link'),
        expect.any(Date),
      );
    });

    it('is the uniform 404 without an active link', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(null);

      await expect(service.validateGuestLink('stale')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('getBookingContext', () => {
    it('shows the booking basics, and that a guest can still be added', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(
        linkBooking([
          GuestRegistrationStatus.Submitted,
          GuestRegistrationStatus.Pending,
        ]),
      );

      const context = await service.getBookingContext('link');

      expect(context).toEqual({
        bookingId: bookingId.toString(),
        accommodationName: 'Apartment',
        checkIn: '2030-01-01',
        checkOut: '2030-01-05',
        newGuests: 'available',
      });
      expect(repository.findByGuestLinkToken).toHaveBeenCalledWith(
        access.hashToken('link'),
        expect.any(Date),
      );
    });

    it('says the booking is full when nothing is pending', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(
        linkBooking([GuestRegistrationStatus.Submitted]),
      );

      const context = await service.getBookingContext('link');

      expect(context.newGuests).toBe('full');
    });

    it('is the uniform 404 without an active link', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(null);

      await expect(service.getBookingContext('stale')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('submitRegistration', () => {
    it('submits the next pending registration and notifies the host', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(
        linkBooking([
          GuestRegistrationStatus.Submitted,
          GuestRegistrationStatus.Pending,
        ]),
      );
      repository.submitGuestRegistration.mockResolvedValue({
        booking: writtenBooking(secondId),
        outcome: 'submission',
      });

      const result = await service.submitRegistration('link', dto);

      expect(repository.submitGuestRegistration).toHaveBeenCalledWith(
        access.hashToken('link'),
        secondId,
        expect.objectContaining({ surname: 'Smith', documentKey: 'USA:123' }),
        expect.any(Date),
      );
      expect(result).toEqual({ bookingId: bookingId.toString() });
      expect(notifier.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          guestId: secondId,
          outcome: 'submission',
          writer: 'guest',
        }),
      );
    });

    it('is a BOOKING_FULL 409 when nothing is pending', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(
        linkBooking([GuestRegistrationStatus.Submitted]),
      );

      const error = await service
        .submitRegistration('link', dto)
        .catch((caught: unknown) => caught);

      expect(codeOf(error)).toBe('BOOKING_FULL');
      expect(repository.submitGuestRegistration).not.toHaveBeenCalled();
    });

    it('moves on to the next pending registration after losing a race', async () => {
      repository.findByGuestLinkToken
        .mockResolvedValueOnce(
          linkBooking([
            GuestRegistrationStatus.Pending,
            GuestRegistrationStatus.Pending,
          ]),
        )
        .mockResolvedValueOnce(
          linkBooking([
            GuestRegistrationStatus.Submitted,
            GuestRegistrationStatus.Pending,
          ]),
        );
      repository.submitGuestRegistration
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({
          booking: writtenBooking(secondId),
          outcome: 'submission',
        });

      const result = await service.submitRegistration('link', dto);

      expect(result).toEqual({ bookingId: bookingId.toString() });
      expect(repository.submitGuestRegistration).toHaveBeenLastCalledWith(
        access.hashToken('link'),
        secondId,
        expect.anything(),
        expect.any(Date),
      );
    });

    it('is BOOKING_FULL when another submission took the last registration', async () => {
      repository.findByGuestLinkToken
        .mockResolvedValueOnce(linkBooking([GuestRegistrationStatus.Pending]))
        .mockResolvedValueOnce(
          linkBooking([GuestRegistrationStatus.Submitted]),
        );
      repository.submitGuestRegistration.mockResolvedValue(null);

      const error = await service
        .submitRegistration('link', dto)
        .catch((caught: unknown) => caught);

      expect(codeOf(error)).toBe('BOOKING_FULL');
    });

    it('is a DUPLICATE_DOCUMENT 409 when the booking already holds the document, as on a retried submission', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(
        linkBooking([GuestRegistrationStatus.Pending]),
      );
      repository.submitGuestRegistration.mockResolvedValue(null);
      repository.hasDuplicateDocument.mockResolvedValue(true);

      const error = await service
        .submitRegistration('link', dto)
        .catch((caught: unknown) => caught);

      expect(codeOf(error)).toBe('DUPLICATE_DOCUMENT');
      expect(repository.hasDuplicateDocument).toHaveBeenCalledWith(
        bookingId,
        'USA:123',
      );
    });

    it('is the uniform 404, not DUPLICATE_DOCUMENT, when access ends before the failed write is explained', async () => {
      repository.findByGuestLinkToken
        .mockResolvedValueOnce(linkBooking([GuestRegistrationStatus.Pending]))
        .mockResolvedValueOnce(null);
      repository.submitGuestRegistration.mockResolvedValue(null);
      repository.hasDuplicateDocument.mockResolvedValue(true);

      await expect(service.submitRegistration('link', dto)).rejects.toThrow(
        NotFoundException,
      );
      expect(repository.hasDuplicateDocument).not.toHaveBeenCalled();
    });

    it('is the uniform 404, not a conflict, when access ends after the last attempt', async () => {
      // Five reads that each lead to a lost race, then access is gone.
      for (let read = 0; read < 5; read += 1) {
        repository.findByGuestLinkToken.mockResolvedValueOnce(
          linkBooking([GuestRegistrationStatus.Pending]),
        );
      }
      repository.findByGuestLinkToken.mockResolvedValueOnce(null);
      repository.submitGuestRegistration.mockResolvedValue(null);

      await expect(service.submitRegistration('link', dto)).rejects.toThrow(
        NotFoundException,
      );
      expect(repository.submitGuestRegistration).toHaveBeenCalledTimes(5);
    });

    it('is a 409 when every attempt loses a race while access stays valid', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(
        linkBooking([GuestRegistrationStatus.Pending]),
      );
      repository.submitGuestRegistration.mockResolvedValue(null);

      await expect(service.submitRegistration('link', dto)).rejects.toThrow(
        ConflictException,
      );
      expect(repository.submitGuestRegistration).toHaveBeenCalledTimes(5);
    });

    it('is the uniform 404 when the link stops working mid-submission', async () => {
      repository.findByGuestLinkToken
        .mockResolvedValueOnce(linkBooking([GuestRegistrationStatus.Pending]))
        .mockResolvedValueOnce(null);
      repository.submitGuestRegistration.mockResolvedValue(null);

      await expect(service.submitRegistration('link', dto)).rejects.toThrow(
        NotFoundException,
      );
      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });
});
