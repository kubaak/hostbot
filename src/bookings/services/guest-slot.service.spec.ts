import { Types } from 'mongoose';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { GuestSlotService } from './guest-slot.service';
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

  const createMockSlot = (
    overrides?: Partial<GuestRegistration>,
  ): GuestRegistration => {
    return {
      _id: new Types.ObjectId(),
      status: GuestRegistrationStatus.Pending,
      details: undefined,
      submittedAt: undefined,
      updatedAt: undefined,
      ...overrides,
    };
  };

  const bookingOf = (...slots: GuestRegistration[]): BookingDocument =>
    createMockBooking({
      guestRegistrations: slots,
      // The lead guest plus the extra guests.
      guestCount: slots.length + 1,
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

  describe('createGuestDetails', () => {
    it('derives the document key from citizenship and the normalized number', () => {
      expect(service.createGuestDetails(guestDto).documentKey).toBe(
        'USA:AB123456',
      );
    });
  });

  describe('assertUniqueDocument', () => {
    const submittedWith = (
      documentNumber: string,
      citizenshipCode = CitizenshipCode.USA,
      withKey = true,
    ): GuestRegistration => {
      const details = service.createGuestDetails({
        ...guestDto,
        documentNumber,
        citizenshipCode,
      });

      if (!withKey) delete details.documentKey;

      return createMockSlot({
        status: GuestRegistrationStatus.Submitted,
        details,
      });
    };

    it('rejects a document another registration holds, however it was typed', () => {
      const slot = createMockSlot();
      const booking = bookingOf(slot, submittedWith('AB123456'));

      expect(() =>
        service.assertUniqueDocument(
          booking,
          slot._id,
          service.createGuestDetails(guestDto),
        ),
      ).toThrow(ConflictException);
    });

    it('checks details saved before the key existed', () => {
      const slot = createMockSlot();
      const booking = bookingOf(
        slot,
        submittedWith('AB123456', undefined, false),
      );

      expect(() =>
        service.assertUniqueDocument(
          booking,
          slot._id,
          service.createGuestDetails(guestDto),
        ),
      ).toThrow(ConflictException);
    });

    it('allows the same number with another citizenship, and the registration itself', () => {
      const slot = submittedWith('AB123456');
      const booking = bookingOf(
        slot,
        submittedWith('AB123456', CitizenshipCode.CZE),
      );

      expect(() =>
        service.assertUniqueDocument(
          booking,
          slot._id,
          service.createGuestDetails(guestDto),
        ),
      ).not.toThrow();
    });

    it('refuses a host write of a duplicate document', () => {
      const slot = createMockSlot();
      const booking = bookingOf(slot, submittedWith('AB123456'));

      expect(() =>
        service.applyHostGuestDetails(booking, slot, guestDto, new Date()),
      ).toThrow(ConflictException);
      expect(slot.status).toBe(GuestRegistrationStatus.Pending);
    });
  });

  describe('lead guest', () => {
    it('creates no extra guest slots for a booking of one', () => {
      expect(service.createExtraGuestSlots(1)).toEqual([]);
      expect(service.createExtraGuestSlots(3)).toHaveLength(2);
    });

    it('rejects an extra guest with the lead guest’s document, and the reverse', () => {
      const lead = createMockLead({
        status: GuestRegistrationStatus.Submitted,
        details: service.createRegistrationDetails(guestDto),
      });
      const slot = createMockSlot();
      const booking = createMockBooking({
        leadGuest: lead,
        guestRegistrations: [slot],
        guestCount: 2,
      });
      const details = service.createGuestDetails(guestDto);

      expect(() =>
        service.assertUniqueDocument(booking, slot._id, details),
      ).toThrow(ConflictException);
      expect(() =>
        service.assertUniqueDocument(booking, lead._id, details),
      ).not.toThrow();

      const other = bookingOf({
        ...createMockSlot(),
        status: GuestRegistrationStatus.Submitted,
        details,
      });

      expect(() =>
        service.applyHostLeadGuestDetails(other, guestDto, new Date()),
      ).toThrow(ConflictException);
    });

    it('fills the lead guest: the written name renames it, the rest become its details', () => {
      const booking = bookingOf();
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
  });

  describe('findNextPendingSlot', () => {
    it('returns the first pending registration, or undefined when full', () => {
      const submitted = createMockSlot({
        status: GuestRegistrationStatus.Submitted,
      });
      const pending = createMockSlot();

      expect(service.findNextPendingSlot(bookingOf(submitted, pending))).toBe(
        pending,
      );
      expect(service.findNextPendingSlot(bookingOf(submitted))).toBeUndefined();
    });
  });

  describe('releaseSlot', () => {
    it('returns a submitted registration to pending and removes its details', () => {
      const slot = createMockSlot({
        status: GuestRegistrationStatus.Submitted,
        details: service.createGuestDetails(guestDto),
        author: RegistrationAuthor.Guest,
        submittedAt: new Date(),
        updatedAt: new Date(),
      });

      service.releaseSlot(slot);

      expect(slot).toEqual({
        _id: slot._id,
        status: GuestRegistrationStatus.Pending,
        details: undefined,
        author: undefined,
        submittedAt: undefined,
        updatedAt: undefined,
      });
    });

    it('rejects a pending registration with 409', () => {
      expect(() => service.releaseSlot(createMockSlot())).toThrow(
        ConflictException,
      );
    });
  });

  describe('createPendingSlots', () => {
    it('should create pending slots with correct count', () => {
      const slots = service.createPendingSlots(3);

      expect(slots).toHaveLength(3);
      slots.forEach((slot) => {
        expect(slot.status).toBe(GuestRegistrationStatus.Pending);
      });
    });

    it('should create empty array for count 0', () => {
      const slots = service.createPendingSlots(0);

      expect(slots).toHaveLength(0);
    });
  });

  describe('applyHostGuestDetails author', () => {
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

    it('makes the host the author when filling a pending registration', () => {
      const slot = createMockSlot({ status: GuestRegistrationStatus.Pending });

      service.applyHostGuestDetails(bookingOf(slot), slot, dto, new Date());

      expect(slot.author).toBe(RegistrationAuthor.Host);
    });

    it.each([RegistrationAuthor.Guest, RegistrationAuthor.Coordinator])(
      'keeps a %s author on a host correction',
      (author) => {
        const slot = createMockSlot({
          status: GuestRegistrationStatus.Submitted,
          author,
        });

        service.applyHostGuestDetails(bookingOf(slot), slot, dto, new Date());

        expect(slot.author).toBe(author);
      },
    );

    it('keeps a missing author missing, so the registration stays guest-written', () => {
      const slot = createMockSlot({
        status: GuestRegistrationStatus.Submitted,
      });

      service.applyHostGuestDetails(bookingOf(slot), slot, dto, new Date());

      expect(slot.author).toBeUndefined();
    });
  });

  describe('applyGuestCountUpdate', () => {
    it('should increase slot count by creating new pending slots', () => {
      const booking = createMockBooking({
        guestRegistrations: [createMockSlot()],
        guestCount: 1,
      });

      service.applyGuestCountUpdate(booking, { guestCount: 3 });

      expect(booking.guestRegistrations).toHaveLength(3);
      expect(booking.guestCount).toBe(3);
    });

    it('should throw when reducing without IDs', () => {
      const booking = createMockBooking({
        guestRegistrations: [createMockSlot(), createMockSlot()],
        guestCount: 2,
      });

      expect(() =>
        service.applyGuestCountUpdate(booking, { guestCount: 1 }),
      ).toThrow(BadRequestException);
    });

    it('should do nothing when guestCount equals current', () => {
      const slot = createMockSlot();
      const booking = createMockBooking({
        guestRegistrations: [slot],
        guestCount: 1,
      });

      service.applyGuestCountUpdate(booking, { guestCount: 1 });

      expect(booking.guestRegistrations).toHaveLength(1);
      expect(booking.guestCount).toBe(1);
    });
  });

  describe('reduceSlotCount', () => {
    it('should reduce slots by requested IDs', () => {
      const slot1 = createMockSlot({ _id: new Types.ObjectId() });
      const slot2 = createMockSlot({ _id: new Types.ObjectId() });
      const slot3 = createMockSlot({ _id: new Types.ObjectId() });
      const booking = createMockBooking({
        guestRegistrations: [slot1, slot2, slot3],
        guestCount: 4,
      });

      service.applyGuestCountUpdate(booking, {
        guestCount: 3,
        guestRegistrationIds: [slot1._id.toString(), slot2._id.toString()],
      });

      expect(booking.guestRegistrations).toHaveLength(2);
      expect(booking.guestCount).toBe(3);
    });

    it('should throw when new count equals current count', () => {
      const slot = createMockSlot({ _id: new Types.ObjectId() });
      const booking = bookingOf(slot);

      expect(() =>
        service.applyGuestCountUpdate(booking, {
          guestCount: 2,
          guestRegistrationIds: [slot._id.toString()],
        }),
      ).toThrow(BadRequestException);
    });

    it('should throw when the IDs are not the new count less the lead guest', () => {
      const slot1 = createMockSlot({ _id: new Types.ObjectId() });
      const slot2 = createMockSlot({ _id: new Types.ObjectId() });
      const booking = bookingOf(slot1, slot2);

      // Two guests are the lead guest plus one extra guest, not two.
      expect(() =>
        service.applyGuestCountUpdate(booking, {
          guestCount: 2,
          guestRegistrationIds: [slot1._id.toString(), slot2._id.toString()],
        }),
      ).toThrow(BadRequestException);
    });

    it('should throw when ID does not belong to booking', () => {
      const booking = bookingOf(createMockSlot(), createMockSlot());

      expect(() =>
        service.applyGuestCountUpdate(booking, {
          guestCount: 2,
          guestRegistrationIds: [new Types.ObjectId().toString()],
        }),
      ).toThrow(BadRequestException);
    });

    it('reduces to the lead guest alone, keeping no extra guests', () => {
      const booking = bookingOf(createMockSlot(), createMockSlot());

      service.applyGuestCountUpdate(booking, {
        guestCount: 1,
        guestRegistrationIds: [],
      });

      expect(booking.guestRegistrations).toHaveLength(0);
      expect(booking.guestCount).toBe(1);
    });
  });

  describe('findSlot', () => {
    it('should find a slot by ID', () => {
      const slotId = new Types.ObjectId();
      const slot = createMockSlot({ _id: slotId });
      const booking = createMockBooking({
        guestRegistrations: [slot],
      });

      const found = service.findSlot(booking, slotId.toString());

      expect(found._id).toEqual(slotId);
    });

    it('should throw for invalid ID format', () => {
      const booking = createMockBooking();

      expect(() => service.findSlot(booking, 'invalid-id')).toThrow(
        BadRequestException,
      );
    });

    it('should throw when slot not found', () => {
      const booking = createMockBooking({
        guestRegistrations: [createMockSlot()],
      });

      expect(() =>
        service.findSlot(booking, new Types.ObjectId().toString()),
      ).toThrow(NotFoundException);
    });
  });

  describe('applyHostGuestDetails', () => {
    it('should apply details and transition pending to submitted', () => {
      const slot = createMockSlot({ status: GuestRegistrationStatus.Pending });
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
      const now = new Date();

      service.applyHostGuestDetails(bookingOf(slot), slot, dto, now);

      expect(slot.status).toBe(GuestRegistrationStatus.Submitted);
      expect(slot.submittedAt).toBe(now);
      expect(slot.updatedAt).toBe(now);
      expect(slot.details?.surname).toBe('Smith');
    });

    it('should preserve submittedAt for already submitted slot', () => {
      const originalSubmittedAt = new Date('2026-07-01');
      const slot = createMockSlot({
        status: GuestRegistrationStatus.Submitted,
        submittedAt: originalSubmittedAt,
      });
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
      const now = new Date('2026-07-15');

      service.applyHostGuestDetails(bookingOf(slot), slot, dto, now);

      expect(slot.status).toBe(GuestRegistrationStatus.Submitted);
      expect(slot.submittedAt).toBe(originalSubmittedAt);
      expect(slot.updatedAt).toBe(now);
    });

    it('should include visaNumber when provided', () => {
      const slot = createMockSlot({ status: GuestRegistrationStatus.Pending });
      const dto = {
        surname: 'Smith',
        givenNames: 'John',
        dateOfBirth: '1988-05-12',
        citizenshipCode: CitizenshipCode.USA,
        purposeCode: PurposeCode.Tourism,
        documentNumber: '123456',
        permanentHomeAddress: '123 Main St',
        hasPermanentResidenceInCzechRepublic: false,
        visaNumber: 'V123456',
      };
      const now = new Date();

      service.applyHostGuestDetails(bookingOf(slot), slot, dto, now);

      expect(slot.details?.visaNumber).toBe('V123456');
    });

    it('should drop purpose and visa for a Czech permanent resident', () => {
      const slot = createMockSlot({ status: GuestRegistrationStatus.Pending });
      const dto = {
        surname: 'Novak',
        givenNames: 'Jan',
        dateOfBirth: '1988-05-12',
        citizenshipCode: CitizenshipCode.CZE,
        purposeCode: PurposeCode.Tourism,
        documentNumber: '123456',
        permanentHomeAddress: 'Hlavni 1, Praha',
        hasPermanentResidenceInCzechRepublic: true,
        visaNumber: 'V123456',
      };

      service.applyHostGuestDetails(bookingOf(slot), slot, dto, new Date());

      expect(slot.details).not.toHaveProperty('purposeCode');
      expect(slot.details).not.toHaveProperty('visaNumber');
    });
  });

  describe('applyGuestCountUpdate', () => {
    it('should handle increasing guest count', () => {
      const booking = createMockBooking({
        guestRegistrations: [createMockSlot()],
        guestCount: 1,
      });

      service.applyGuestCountUpdate(booking, { guestCount: 3 });

      expect(booking.guestRegistrations).toHaveLength(3);
      expect(booking.guestCount).toBe(3);
    });

    it('should handle decreasing guest count with IDs', () => {
      const slot1 = createMockSlot({ _id: new Types.ObjectId() });
      const slot2 = createMockSlot({ _id: new Types.ObjectId() });
      const slot3 = createMockSlot({ _id: new Types.ObjectId() });
      const booking = createMockBooking({
        guestRegistrations: [slot1, slot2, slot3],
        guestCount: 4,
      });

      service.applyGuestCountUpdate(booking, {
        guestCount: 3,
        guestRegistrationIds: [slot1._id.toString(), slot2._id.toString()],
      });

      expect(booking.guestRegistrations).toHaveLength(2);
      expect(booking.guestCount).toBe(3);
    });

    it('should throw when reducing without IDs', () => {
      const booking = createMockBooking({
        guestRegistrations: [createMockSlot(), createMockSlot()],
        guestCount: 2,
      });

      expect(() =>
        service.applyGuestCountUpdate(booking, { guestCount: 1 }),
      ).toThrow(BadRequestException);
    });

    it('should do nothing when guestCount equals current', () => {
      const slot = createMockSlot();
      const booking = createMockBooking({
        guestRegistrations: [slot],
        guestCount: 1,
      });

      service.applyGuestCountUpdate(booking, { guestCount: 1 });

      expect(booking.guestRegistrations).toHaveLength(1);
      expect(booking.guestCount).toBe(1);
    });
  });

  describe('assertExpectedUpdatedAt', () => {
    const savedAt = new Date('2026-07-15T14:00:00.000Z');
    const slot = (updatedAt?: Date): GuestRegistration => ({
      _id: new Types.ObjectId(),
      status: GuestRegistrationStatus.Submitted,
      updatedAt,
    });

    it('skips the check when no precondition is sent', () => {
      expect(
        service.assertExpectedUpdatedAt(slot(savedAt), undefined),
      ).toBeUndefined();
    });

    it('accepts a matching save time, and null for a never-saved slot', () => {
      expect(
        service.assertExpectedUpdatedAt(slot(savedAt), savedAt.toISOString()),
      ).toEqual(savedAt);
      expect(service.assertExpectedUpdatedAt(slot(), null)).toBeNull();
    });

    it('rejects a draft based on an older or missing save with 409', () => {
      expect(() =>
        service.assertExpectedUpdatedAt(
          slot(savedAt),
          '2026-07-15T13:00:00.000Z',
        ),
      ).toThrow(ConflictException);
      expect(() =>
        service.assertExpectedUpdatedAt(slot(savedAt), null),
      ).toThrow(ConflictException);
      expect(() =>
        service.assertExpectedUpdatedAt(slot(), savedAt.toISOString()),
      ).toThrow(ConflictException);
    });
  });
});
