import { Types } from 'mongoose';
import { BookingMapper } from './booking.mapper';
import {
  BookingStatus,
  GuestRegistrationStatus,
} from '../schemas/booking.schema';
import type {
  BookingDocument,
  GuestRegistration,
} from '../schemas/booking.schema';
import { CitizenshipCode } from '../schemas/citizenship-code.enum';
import { PurposeCode } from '../schemas/purpose-code.enum';
import { RegistrationAuthor } from '../schemas/registration-author.enum';

describe('BookingMapper', () => {
  let mapper: BookingMapper;

  beforeEach(() => {
    mapper = new BookingMapper();
  });

  const lead = {
    _id: new Types.ObjectId(),
    firstName: 'Jana',
    lastName: 'Nováková',
    status: GuestRegistrationStatus.Pending,
  };
  const leadSummary = {
    id: lead._id.toString(),
    firstName: 'Jana',
    lastName: 'Nováková',
    status: GuestRegistrationStatus.Pending,
  };

  const createMockBooking = (
    overrides?: Partial<BookingDocument>,
  ): BookingDocument => {
    const booking = {
      _id: new Types.ObjectId(),
      hostId: new Types.ObjectId(),
      accommodationId: new Types.ObjectId(),
      accommodationName: 'Test Apartment',
      accommodationTimeZone: 'Europe/Prague',
      externalReference: 'REF-001',
      leadGuest: lead,
      checkIn: '2026-08-10',
      checkOut: '2026-08-14',
      status: BookingStatus.Open,
      guestCount: 3,
      guestRegistrations: [],
      coordinatorAccess: {
        tokenHash: 'hash123',
        issuedAt: new Date('2026-07-01'),
        expiresAt: new Date('2026-08-10T00:00:00.000Z'),
      },
      createdAt: new Date('2026-07-01'),
      updatedAt: new Date('2026-07-01'),
      isModified: () => false,
      set: jest.fn(),
    } as unknown as BookingDocument;

    return { ...booking, ...overrides } as BookingDocument;
  };

  const createMockSlot = (
    overrides?: Partial<GuestRegistration>,
  ): GuestRegistration => {
    const slot = {
      _id: new Types.ObjectId(),
      status: GuestRegistrationStatus.Pending,
      claim: undefined,
      details: undefined,
      submittedAt: undefined,
      updatedAt: undefined,
    };

    return { ...slot, ...overrides };
  };

  describe('toBookingResponse', () => {
    it('should map booking to list response', () => {
      const booking = createMockBooking();
      const result = mapper.toBookingResponse(booking);

      expect(result.id).toBe(booking._id.toString());
      expect(result.accommodationId).toBe(booking.accommodationId.toString());
      expect(result.accommodationName).toBe('Test Apartment');
      expect(result.externalReference).toBe('REF-001');
      expect({ ...result.leadGuest }).toEqual(leadSummary);
      expect(result.leadGuest).not.toHaveProperty('details');
      expect(result.checkIn).toBe('2026-08-10');
      expect(result.checkOut).toBe('2026-08-14');
      expect(result.status).toBe(BookingStatus.Open);
      expect(result.guestCount).toBe(3);
      expect(result.createdAt).toBe(booking.createdAt.toISOString());
    });

    it('maps the lead guest summary, never its details', () => {
      const booking = createMockBooking({
        leadGuest: {
          ...lead,
          status: GuestRegistrationStatus.Submitted,
          author: RegistrationAuthor.Coordinator,
          details: { documentNumber: 'SECRET' },
        } as unknown as BookingDocument['leadGuest'],
      });
      const result = mapper.toBookingResponse(booking);

      expect(JSON.stringify(result)).not.toContain('SECRET');
      expect(result.leadGuest.author).toBe(RegistrationAuthor.Coordinator);
    });

    it('should map booking without optional fields', () => {
      const booking = createMockBooking({ externalReference: undefined });
      const result = mapper.toBookingResponse(booking);

      expect(result.externalReference).toBeUndefined();
    });
  });

  describe('toBookingDetailResponse', () => {
    it('should map booking to detail response with guest registrations', () => {
      const slots = [
        createMockSlot({ _id: new Types.ObjectId() }),
        createMockSlot({
          _id: new Types.ObjectId(),
          status: GuestRegistrationStatus.Submitted,
        }),
      ];
      const booking = createMockBooking({ guestRegistrations: slots });
      const result = mapper.toBookingDetailResponse(booking);

      expect(result.submittedGuestCount).toBe(1);
      expect({ ...result.leadGuest }).toEqual(leadSummary);
      expect(result.guestRegistrations).toHaveLength(2);
      expect(result.guestRegistrations[0].status).toBe(
        GuestRegistrationStatus.Pending,
      );
      expect(result.guestRegistrations[1].status).toBe(
        GuestRegistrationStatus.Submitted,
      );
    });

    it('should map submitted guest count correctly', () => {
      const slots = [
        createMockSlot({ status: GuestRegistrationStatus.Pending }),
        createMockSlot({ status: GuestRegistrationStatus.Submitted }),
        createMockSlot({ status: GuestRegistrationStatus.Submitted }),
      ];
      const booking = createMockBooking({ guestRegistrations: slots });
      const result = mapper.toBookingDetailResponse(booking);

      expect(result.submittedGuestCount).toBe(2);
    });

    it('maps a submitted lead guest with its name in the details, and counts it', () => {
      const submittedAt = new Date('2026-07-15T10:00:00.000Z');
      const booking = createMockBooking({
        leadGuest: {
          ...lead,
          status: GuestRegistrationStatus.Submitted,
          author: RegistrationAuthor.Host,
          submittedAt,
          updatedAt: submittedAt,
          details: {
            dateOfBirth: '1988-05-12',
            citizenshipCode: CitizenshipCode.CZE,
            documentNumber: 'AB123',
            permanentHomeAddress: 'Prague',
            hasPermanentResidenceInCzechRepublic: true,
            documentKey: 'CZE:AB123',
          },
        },
      });
      const result = mapper.toBookingDetailResponse(booking);

      expect(result.submittedGuestCount).toBe(1);
      expect(result.leadGuest).toMatchObject({
        id: lead._id.toString(),
        firstName: 'Jana',
        lastName: 'Nováková',
        status: GuestRegistrationStatus.Submitted,
        author: RegistrationAuthor.Host,
        submittedAt: submittedAt.toISOString(),
        updatedAt: submittedAt.toISOString(),
        details: {
          surname: 'Nováková',
          givenNames: 'Jana',
          dateOfBirth: '1988-05-12',
          documentNumber: 'AB123',
        },
      });
    });
  });

  describe('toCreateBookingResponse', () => {
    it('should include one-time coordinator token only when explicitly supplied', () => {
      const booking = createMockBooking();
      const rawToken = 'secret-coordinator-token';

      const result = mapper.toCreateBookingResponse(booking, rawToken);

      expect(result.coordinatorToken).toBe(rawToken);
      expect(result.id).toBe(booking._id.toString());
      expect(result.accommodationName).toBe('Test Apartment');
      expect({ ...result.leadGuest }).toEqual(leadSummary);
    });

    it('should not include coordinator token for normal booking responses', () => {
      const booking = createMockBooking();
      const result = mapper.toBookingResponse(booking);

      expect(result).not.toHaveProperty('coordinatorToken');
    });
  });

  describe('toCoordinatorBookingResponse', () => {
    const details = {
      surname: 'Smith',
      givenNames: 'John',
      dateOfBirth: '1988-05-12',
      citizenshipCode: CitizenshipCode.USA,
      purposeCode: PurposeCode.Tourism,
      documentNumber: '123456',
      permanentHomeAddress: '123 Main St',
      hasPermanentResidenceInCzechRepublic: false,
    };

    it('maps only the guest name of the details', () => {
      const now = new Date('2026-07-15');
      const slots = [
        createMockSlot({
          status: GuestRegistrationStatus.Submitted,
          author: RegistrationAuthor.Guest,
          details,
        }),
        createMockSlot(),
      ];
      const booking = createMockBooking({ guestRegistrations: slots });
      const result = mapper.toCoordinatorBookingResponse(booking, now);

      expect(result.bookingId).toBe(booking._id.toString());
      expect(result.accommodationName).toBe('Test Apartment');
      expect({ ...result.leadGuest }).toEqual(leadSummary);
      expect(result.checkIn).toBe('2026-08-10');
      expect(result.checkOut).toBe('2026-08-14');
      expect(result.guestCount).toBe(3);
      expect(result.submittedGuestCount).toBe(1);
      expect({ ...result.guestRegistrations[0] }).toEqual({
        id: slots[0]._id.toString(),
        status: GuestRegistrationStatus.Submitted,
        surname: 'Smith',
        givenNames: 'John',
        author: RegistrationAuthor.Guest,
        updatedAt: undefined,
      });
      expect(result.guestRegistrations[1].surname).toBeUndefined();
    });

    it.each([
      ['no guest link', undefined, false],
      [
        'an active guest link',
        {
          tokenHash: 'h',
          issuedAt: new Date(),
          expiresAt: new Date('2026-08-10'),
        },
        true,
      ],
      [
        'a revoked guest link',
        {
          tokenHash: 'h',
          issuedAt: new Date(),
          expiresAt: new Date('2026-08-10'),
          revokedAt: new Date('2026-07-10'),
        },
        false,
      ],
      [
        'an expired guest link',
        {
          tokenHash: 'h',
          issuedAt: new Date(),
          expiresAt: new Date('2026-07-01'),
        },
        false,
      ],
    ])(
      'reports hasActiveGuestLink with %s',
      (_label, guestLinkAccess, expected) => {
        const booking = createMockBooking({ guestLinkAccess });

        expect(
          mapper.toCoordinatorBookingResponse(booking, new Date('2026-07-15'))
            .hasActiveGuestLink,
        ).toBe(expected);
      },
    );
  });

  describe('toGuestRegistrationResponse', () => {
    it('should map guest registration with details', () => {
      const details = {
        surname: 'Smith',
        givenNames: 'John',
        dateOfBirth: '1988-05-12',
        citizenshipCode: CitizenshipCode.USA,
        purposeCode: PurposeCode.Tourism,
        documentNumber: '123456',
        permanentHomeAddress: '123 Main St',
        hasPermanentResidenceInCzechRepublic: false,
      };
      const submittedAt = new Date('2026-07-15T10:00:00.000Z');
      const slot = createMockSlot({
        status: GuestRegistrationStatus.Submitted,
        details,
        submittedAt,
      });

      const result = mapper.toGuestRegistrationResponse(slot);

      expect(result.id).toBe(slot._id.toString());
      expect(result.status).toBe(GuestRegistrationStatus.Submitted);
      expect(result.details).toBeDefined();
      expect(result.details?.surname).toBe('Smith');
      expect(result.submittedAt).toBe(submittedAt.toISOString());
    });

    it('should map pending guest registration without details', () => {
      const slot = createMockSlot({ status: GuestRegistrationStatus.Pending });

      const result = mapper.toGuestRegistrationResponse(slot);

      expect(result.status).toBe(GuestRegistrationStatus.Pending);
      expect(result.details).toBeUndefined();
      expect(result.submittedAt).toBeUndefined();
    });
  });

  describe('toGuestBookingContextResponse', () => {
    const booking = {
      _id: new Types.ObjectId(),
      accommodationName: 'Test Apartment',
      checkIn: '2026-08-10',
      checkOut: '2026-08-14',
    };

    it.each([
      [true, 'available'],
      [false, 'full'],
    ])(
      'with a pending registration %s, new guests are %s',
      (hasPendingRegistration, expected) => {
        expect(
          mapper.toGuestBookingContextResponse(booking, hasPendingRegistration)
            .newGuests,
        ).toBe(expected);
      },
    );

    it('maps the booking basics and no registration', () => {
      expect(mapper.toGuestBookingContextResponse(booking, true)).toEqual({
        bookingId: booking._id.toString(),
        accommodationName: 'Test Apartment',
        checkIn: '2026-08-10',
        checkOut: '2026-08-14',
        newGuests: 'available',
      });
    });
  });

  describe('toGuestDetailsResponse', () => {
    it('should map all guest details fields', () => {
      const details = {
        surname: 'Smith',
        givenNames: 'John Michael',
        dateOfBirth: '1988-05-12',
        citizenshipCode: CitizenshipCode.USA,
        purposeCode: PurposeCode.Tourism,
        documentNumber: 'AB123456',
        visaNumber: 'V123456',
        permanentHomeAddress: '123 Main Street, Boston, USA',
        hasPermanentResidenceInCzechRepublic: false,
      };

      const result = mapper.toGuestDetailsResponse(details, details);

      expect(result.surname).toBe('Smith');
      expect(result.givenNames).toBe('John Michael');
      expect(result.dateOfBirth).toBe('1988-05-12');
      expect(result.citizenshipCode).toBe('USA');
      expect(result.purposeCode).toBe('10');
      expect(result.documentNumber).toBe('AB123456');
      expect(result.visaNumber).toBe('V123456');
      expect(result.permanentHomeAddress).toBe('123 Main Street, Boston, USA');
      expect(result.hasPermanentResidenceInCzechRepublic).toBe(false);
    });
  });
});
