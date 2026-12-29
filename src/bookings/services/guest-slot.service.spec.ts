import { Types } from 'mongoose';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { GuestSlotService } from './guest-slot.service';
import { RegistrationConflictCode } from './registration-errors';
import { GuestRegistrationStatus } from '../schemas/booking.schema';
import type {
  BookingDocument,
  GuestRegistration,
  LeadGuest,
} from '../schemas/booking.schema';
import { CitizenshipCode } from '../schemas/citizenship-code.enum';
import { PurposeCode } from '../schemas/purpose-code.enum';
import { RegistrationAuthor } from '../schemas/registration-author.enum';

describe('GuestSlotService', () => {
  let service: GuestSlotService;

  beforeEach(() => {
    service = new GuestSlotService();
  });

  const guestDto = {
    surname: 'Smith',
    givenNames: 'John',
    dateOfBirth: '1988-05-12',
    citizenshipCode: CitizenshipCode.USA,
    purposeCode: PurposeCode.Tourism,
    documentNumber: 'ab 123-456',
    permanentHomeAddress: '123 Main St',
    hasPermanentResidenceInCzechRepublic: false,
  };

  const createMockBooking = (
    overrides?: Partial<BookingDocument>,
  ): BookingDocument => {
    let registrations: GuestRegistration[] =
      overrides?.guestRegistrations ?? [];
    let count: number = overrides?.guestCount ?? 1;

    const mock: Partial<BookingDocument> = {
      leadGuest: overrides?.leadGuest ?? createMockLead(),
      get guestRegistrations() {
        return registrations;
      },
      set guestRegistrations(value: GuestRegistration[]) {
        registrations = value;
      },
      get guestCount() {
        return count;
      },
      set guestCount(value: number) {
        count = value;
      },
      isModified: () => true,
      set: ((path: string, value: unknown) => {
        if (path === 'guestRegistrations') {
          registrations = value as GuestRegistration[];
        }
      }) as unknown as BookingDocument['set'],
    };

    return mock as unknown as BookingDocument;
  };

  function createMockLead(overrides?: Partial<LeadGuest>): LeadGuest {
    return {
      _id: new Types.ObjectId(),
      firstName: 'Jana',
      lastName: 'Nováková',
      status: GuestRegistrationStatus.Pending,
      ...overrides,
    };
  }

  const createRegistration = (
    overrides?: Partial<GuestRegistration>,
    documentNumber = '999',
  ): GuestRegistration => {
    const at = new Date('2026-07-01T10:00:00.000Z');

    return {
      _id: new Types.ObjectId(),
      details: service.createGuestDetails({ ...guestDto, documentNumber }),
      author: RegistrationAuthor.Guest,
      submittedAt: at,
      updatedAt: at,
      ...overrides,
    };
  };

  /** A booking with room for `free` more guests besides the registrations. */
  const bookingOf = (
    registrations: GuestRegistration[],
    free = 0,
  ): BookingDocument =>
    createMockBooking({
      guestRegistrations: registrations,
      // The lead guest plus the extra guests.
      guestCount: registrations.length + 1 + free,
    });

  describe('createGuestDetails', () => {
    it('derives the document key from citizenship and the normalized number', () => {
      expect(service.createGuestDetails(guestDto).documentKey).toBe(
        'USA:AB123456',
      );
    });

    it('includes the visa number when provided', () => {
      expect(
        service.createGuestDetails({ ...guestDto, visaNumber: 'V123456' })
          .visaNumber,
      ).toBe('V123456');
    });

    it('drops purpose and visa for a Czech permanent resident', () => {
      const details = service.createGuestDetails({
        ...guestDto,
        hasPermanentResidenceInCzechRepublic: true,
        visaNumber: 'V123456',
      });

      expect(details).not.toHaveProperty('purposeCode');
      expect(details).not.toHaveProperty('visaNumber');
    });
  });

  describe('hasPlaceForGuest', () => {
    it('leaves a place while there are fewer registrations than the guest count less the lead guest', () => {
      expect(
        service.hasPlaceForGuest(bookingOf([createRegistration()], 1)),
      ).toBe(true);
      expect(service.hasPlaceForGuest(bookingOf([createRegistration()]))).toBe(
        false,
      );
    });

    it('has no place in a booking for the lead guest alone', () => {
      expect(service.hasPlaceForGuest(bookingOf([]))).toBe(false);
    });
  });

  describe('assertUniqueDocument', () => {
    it('rejects a document another registration holds, however it was typed', () => {
      const booking = bookingOf([createRegistration({}, 'AB123456')], 1);

      expect(() =>
        service.assertUniqueDocument(
          booking,
          undefined,
          service.createGuestDetails(guestDto),
        ),
      ).toThrow(ConflictException);
    });

    it('allows the same number with another citizenship, and the registration itself', () => {
      const own = createRegistration({}, 'AB123456');
      const other = createRegistration({
        details: service.createGuestDetails({
          ...guestDto,
          citizenshipCode: CitizenshipCode.CZE,
        }),
      });

      expect(() =>
        service.assertUniqueDocument(
          bookingOf([own, other]),
          own._id,
          service.createGuestDetails(guestDto),
        ),
      ).not.toThrow();
    });

    it('rejects an extra guest with the lead guest’s document, and the reverse', () => {
      const lead = createMockLead({
        status: GuestRegistrationStatus.Submitted,
        details: service.createRegistrationDetails(guestDto),
      });
      const booking = createMockBooking({ leadGuest: lead, guestCount: 2 });
      const details = service.createGuestDetails(guestDto);

      expect(() =>
        service.assertUniqueDocument(booking, undefined, details),
      ).toThrow(ConflictException);
      expect(() =>
        service.assertUniqueDocument(booking, lead._id, details),
      ).not.toThrow();

      const other = bookingOf([createRegistration({}, 'AB123456')]);

      expect(() =>
        service.applyHostLeadGuestDetails(other, guestDto, new Date()),
      ).toThrow(ConflictException);
    });
  });

  describe('addHostGuestRegistration', () => {
    it('adds a registration authored by the host, at the end', () => {
      const existing = createRegistration();
      const booking = bookingOf([existing], 1);
      const now = new Date('2026-07-15T10:00:00.000Z');

      const added = service.addHostGuestRegistration(booking, guestDto, now);

      expect(booking.guestRegistrations).toEqual([existing, added]);
      expect(added).toMatchObject({
        author: RegistrationAuthor.Host,
        submittedAt: now,
        updatedAt: now,
        details: { surname: 'Smith', documentKey: 'USA:AB123456' },
      });
    });

    it('refuses with BOOKING_FULL when the guest count is reached', () => {
      const booking = bookingOf([createRegistration()]);

      expect(() =>
        service.addHostGuestRegistration(booking, guestDto, new Date()),
      ).toThrow(
        expect.objectContaining({
          response: expect.objectContaining({
            code: RegistrationConflictCode.BookingFull,
          }) as unknown,
        }) as Error,
      );
      expect(booking.guestRegistrations).toHaveLength(1);
    });

    it('refuses a duplicate document and adds nothing', () => {
      const booking = bookingOf([createRegistration({}, 'AB123456')], 1);

      expect(() =>
        service.addHostGuestRegistration(booking, guestDto, new Date()),
      ).toThrow(ConflictException);
      expect(booking.guestRegistrations).toHaveLength(1);
    });
  });

  describe('correctHostGuestDetails', () => {
    it.each([
      RegistrationAuthor.Guest,
      RegistrationAuthor.Coordinator,
      RegistrationAuthor.Host,
    ])('keeps a %s author and the submission time', (author) => {
      const registration = createRegistration({ author });
      const submittedAt = registration.submittedAt;
      const now = new Date('2026-07-15T10:00:00.000Z');

      service.correctHostGuestDetails(
        bookingOf([registration]),
        registration,
        guestDto,
        now,
      );

      expect(registration).toMatchObject({
        author,
        submittedAt,
        updatedAt: now,
        details: { surname: 'Smith' },
      });
    });

    it('refuses a document another registration holds', () => {
      const registration = createRegistration();
      const booking = bookingOf([
        registration,
        createRegistration({}, 'AB123456'),
      ]);

      expect(() =>
        service.correctHostGuestDetails(
          booking,
          registration,
          guestDto,
          new Date(),
        ),
      ).toThrow(ConflictException);
      expect(registration.details.documentNumber).toBe('999');
    });
  });

  describe('releaseRegistration', () => {
    it('removes the registration and frees its place', () => {
      const kept = createRegistration();
      const released = createRegistration({}, '1000');
      const booking = bookingOf([kept, released]);

      service.releaseRegistration(booking, released);

      expect(booking.guestRegistrations).toEqual([kept]);
      expect(service.hasPlaceForGuest(booking)).toBe(true);
    });
  });

  describe('lead guest', () => {
    it('fills the lead guest: the written name renames it, the rest become its details', () => {
      const booking = bookingOf([]);
      const now = new Date('2026-07-15T10:00:00.000Z');

      service.applyHostLeadGuestDetails(booking, guestDto, now);

      expect(booking.leadGuest).toMatchObject({
        firstName: 'John',
        lastName: 'Smith',
        status: GuestRegistrationStatus.Submitted,
        author: RegistrationAuthor.Host,
        submittedAt: now,
        updatedAt: now,
      });
      expect(booking.leadGuest.details).not.toHaveProperty('surname');
      expect(booking.leadGuest.details?.documentKey).toBe('USA:AB123456');
    });

    it('keeps the coordinator as author on a host correction', () => {
      const submittedAt = new Date('2026-07-01T10:00:00.000Z');
      const booking = createMockBooking({
        leadGuest: createMockLead({
          status: GuestRegistrationStatus.Submitted,
          author: RegistrationAuthor.Coordinator,
          submittedAt,
        }),
      });

      service.applyHostLeadGuestDetails(booking, guestDto, new Date());

      expect(booking.leadGuest.author).toBe(RegistrationAuthor.Coordinator);
      expect(booking.leadGuest.submittedAt).toBe(submittedAt);
    });
  });

  describe('applyGuestCountUpdate', () => {
    it('raises the guest count without creating registrations', () => {
      const booking = bookingOf([createRegistration()]);

      service.applyGuestCountUpdate(booking, 4);

      expect(booking.guestCount).toBe(4);
      expect(booking.guestRegistrations).toHaveLength(1);
    });

    it('lowers it down to the registrations plus the lead guest', () => {
      const booking = bookingOf([createRegistration()], 3);

      service.applyGuestCountUpdate(booking, 2);

      expect(booking.guestCount).toBe(2);
    });

    it('refuses to drop below the registrations plus the lead guest with 409', () => {
      const booking = bookingOf([createRegistration(), createRegistration()]);

      expect(() => service.applyGuestCountUpdate(booking, 2)).toThrow(
        ConflictException,
      );
      expect(booking.guestCount).toBe(3);
    });

    it('does nothing without a guest count, or with the same one', () => {
      const booking = bookingOf([createRegistration()], 1);

      service.applyGuestCountUpdate(booking, undefined);
      service.applyGuestCountUpdate(booking, 3);

      expect(booking.guestCount).toBe(3);
    });
  });

  describe('findRegistration', () => {
    it('finds a registration by ID', () => {
      const registration = createRegistration();

      expect(
        service.findRegistration(
          bookingOf([registration]),
          registration._id.toString(),
        ),
      ).toBe(registration);
    });

    it('rejects an invalid ID format with 400', () => {
      expect(() =>
        service.findRegistration(bookingOf([]), 'invalid-id'),
      ).toThrow(BadRequestException);
    });

    it('rejects an unknown or released registration with 404', () => {
      expect(() =>
        service.findRegistration(
          bookingOf([createRegistration()]),
          new Types.ObjectId().toString(),
        ),
      ).toThrow(NotFoundException);
    });
  });

  describe('assertExpectedUpdatedAt', () => {
    const savedAt = new Date('2026-07-15T14:00:00.000Z');

    it('skips the check when no precondition is sent', () => {
      expect(
        service.assertExpectedUpdatedAt({ updatedAt: savedAt }, undefined),
      ).toBeUndefined();
    });

    it('accepts a matching save time, and null for a never-saved lead guest', () => {
      expect(
        service.assertExpectedUpdatedAt(
          { updatedAt: savedAt },
          savedAt.toISOString(),
        ),
      ).toEqual(savedAt);
      expect(service.assertExpectedUpdatedAt({}, null)).toBeNull();
    });

    it('rejects a draft based on an older or missing save with 409', () => {
      expect(() =>
        service.assertExpectedUpdatedAt(
          { updatedAt: savedAt },
          '2026-07-15T13:00:00.000Z',
        ),
      ).toThrow(ConflictException);
      expect(() =>
        service.assertExpectedUpdatedAt({ updatedAt: savedAt }, null),
      ).toThrow(ConflictException);
      expect(() =>
        service.assertExpectedUpdatedAt({}, savedAt.toISOString()),
      ).toThrow(ConflictException);
    });
  });
});
