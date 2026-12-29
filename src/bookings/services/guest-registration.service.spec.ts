import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import { GuestRegistrationService } from './guest-registration.service';
import { BookingRepository } from '../repositories/booking.repository';
import { BookingMapper } from '../mappers/booking.mapper';
import { BookingAccessService } from './booking-access.service';
import { GuestSlotService } from './guest-slot.service';
import { GuestRegistrationNotifier } from '../../notifications/guest-registration-notifier';
import { BookingDocument } from '../schemas/booking.schema';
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
  const bookingId = new Types.ObjectId();

  /** A booking for the lead guest plus `places` extra guests, `registered` of them in. */
  const linkBooking = (places: number, registered: number): BookingDocument =>
    ({
      _id: bookingId,
      accommodationName: 'Apartment',
      checkIn: '2030-01-01',
      checkOut: '2030-01-05',
      guestLinkAccess: { expiresAt },
      guestCount: places + 1,
      guestRegistrations: Array.from({ length: registered }, () => ({
        _id: new Types.ObjectId(),
      })),
    }) as unknown as BookingDocument;

  const addedId = new Types.ObjectId();
  const addedBooking = {
    _id: bookingId,
    guestRegistrations: [
      {
        _id: addedId,
        author: RegistrationAuthor.Guest,
        details: { ...dto, documentKey: 'USA:123' },
      },
    ],
  } as unknown as BookingDocument;

  const repository = {
    findByGuestLinkToken: jest.fn(),
    addGuestRegistrationByGuest: jest.fn(),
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
      repository.findByGuestLinkToken.mockResolvedValue(linkBooking(1, 0));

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
      repository.findByGuestLinkToken.mockResolvedValue(linkBooking(2, 1));

      const context = await service.getBookingContext('link');

      expect(context).toEqual({
        bookingId: bookingId.toString(),
        accommodationName: 'Apartment',
        checkIn: '2030-01-01',
        checkOut: '2030-01-05',
        newGuests: 'available',
      });
    });

    it('says the booking is full when the guest count is reached', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(linkBooking(1, 1));

      const context = await service.getBookingContext('link');

      expect(context.newGuests).toBe('full');
    });

    it('is full for a booking of the lead guest alone', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(linkBooking(0, 0));

      expect((await service.getBookingContext('link')).newGuests).toBe('full');
    });

    it('is the uniform 404 without an active link', async () => {
      repository.findByGuestLinkToken.mockResolvedValue(null);

      await expect(service.getBookingContext('stale')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('submitRegistration', () => {
    it('adds a registration in one atomic write and notifies the host', async () => {
      repository.addGuestRegistrationByGuest.mockResolvedValue({
        booking: addedBooking,
        guestId: addedId,
      });

      const result = await service.submitRegistration('link', dto);

      expect(repository.addGuestRegistrationByGuest).toHaveBeenCalledWith(
        access.hashToken('link'),
        expect.objectContaining({ surname: 'Smith', documentKey: 'USA:123' }),
        expect.any(Date),
      );
      expect(repository.findByGuestLinkToken).not.toHaveBeenCalled();
      expect(result).toEqual({ bookingId: bookingId.toString() });
      expect(notifier.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          guestId: addedId,
          outcome: 'submission',
          writer: 'guest',
        }),
      );
    });

    it('is a BOOKING_FULL 409 when the guest count is reached', async () => {
      repository.addGuestRegistrationByGuest.mockResolvedValue(null);
      repository.findByGuestLinkToken.mockResolvedValue(linkBooking(1, 1));

      const error = await service
        .submitRegistration('link', dto)
        .catch((caught: unknown) => caught);

      expect(codeOf(error)).toBe('BOOKING_FULL');
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('is a DUPLICATE_DOCUMENT 409 when the booking already holds the document, as on a retried submission', async () => {
      repository.addGuestRegistrationByGuest.mockResolvedValue(null);
      // Full as well: the duplicate is the more useful answer.
      repository.findByGuestLinkToken.mockResolvedValue(linkBooking(1, 1));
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

    it('is the uniform 404, not a 409, when access is gone', async () => {
      repository.addGuestRegistrationByGuest.mockResolvedValue(null);
      repository.findByGuestLinkToken.mockResolvedValue(null);
      repository.hasDuplicateDocument.mockResolvedValue(true);

      await expect(service.submitRegistration('link', dto)).rejects.toThrow(
        NotFoundException,
      );
      expect(repository.hasDuplicateDocument).not.toHaveBeenCalled();
      expect(notifier.notify).not.toHaveBeenCalled();
    });

    it('is a plain 409 when nothing explains the failed write', async () => {
      repository.addGuestRegistrationByGuest.mockResolvedValue(null);
      repository.findByGuestLinkToken.mockResolvedValue(linkBooking(2, 1));

      const error = await service
        .submitRegistration('link', dto)
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ConflictException);
      expect(codeOf(error)).toBeUndefined();
      expect(repository.addGuestRegistrationByGuest).toHaveBeenCalledTimes(1);
    });
  });
});
