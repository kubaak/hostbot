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

  const guestDetails = {
    surname: 'Smith',
    givenNames: 'John',
    dateOfBirth: '1988-05-12',
    citizenshipCode: CitizenshipCode.USA,
    purposeCode: PurposeCode.Tourism,
    documentNumber: '123456',
    permanentHomeAddress: '123 Main St',
    hasPermanentResidenceInCzechRepublic: false,
    documentKey: 'USA:123456',
  };

  const createRegistration = (
    overrides?: Partial<GuestRegistration>,
  ): GuestRegistration => {
    const at = new Date('2026-07-15T10:00:00.000Z');

    return {
      _id: new Types.ObjectId(),
      details: guestDetails,
      author: RegistrationAuthor.Guest,
      submittedAt: at,
      updatedAt: at,
      ...overrides,
    };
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
    it('maps the registrations in order, and counts every one as submitted', () => {
      const registrations = [createRegistration(), createRegistration()];
      const booking = createMockBooking({
        guestRegistrations: registrations,
      });
      const result = mapper.toBookingDetailResponse(booking);

      // The lead guest is still pending.
      expect(result.submittedGuestCount).toBe(2);
      expect({ ...result.leadGuest }).toEqual(leadSummary);
      expect(result.guestRegistrations.map(({ id }) => id)).toEqual(
        registrations.map(({ _id }) => _id.toString()),
      );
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
    it('maps only the guest name of the details', () => {
      const now = new Date('2026-07-15');
      const registrations = [createRegistration()];
      const booking = createMockBooking({
        guestRegistrations: registrations,
      });
      const result = mapper.toCoordinatorBookingResponse(booking, now);

      expect(result.bookingId).toBe(booking._id.toString());
      expect(result.accommodationName).toBe('Test Apartment');
      expect({ ...result.leadGuest }).toEqual(leadSummary);
      expect(result.checkIn).toBe('2026-08-10');
      expect(result.checkOut).toBe('2026-08-14');
      expect(result.guestCount).toBe(3);
      expect(result.submittedGuestCount).toBe(1);
      expect({ ...result.guestRegistrations[0] }).toEqual({
        id: registrations[0]._id.toString(),
        surname: 'Smith',
        givenNames: 'John',
        author: RegistrationAuthor.Guest,
        updatedAt: registrations[0].updatedAt.toISOString(),
      });
      expect(JSON.stringify(result)).not.toContain('123456');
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
    it('maps the registration with its details, author and times', () => {
      const registration = createRegistration({
        author: RegistrationAuthor.Coordinator,
      });

      const result = mapper.toGuestRegistrationResponse(registration);

      expect(result).toMatchObject({
        id: registration._id.toString(),
        author: RegistrationAuthor.Coordinator,
        submittedAt: registration.submittedAt.toISOString(),
        updatedAt: registration.updatedAt.toISOString(),
        details: { surname: 'Smith', documentNumber: '123456' },
      });
      expect(result.details).not.toHaveProperty('documentKey');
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
      'with a place for a guest %s, new guests are %s',
      (hasPlaceForGuest, expected) => {
        expect(
          mapper.toGuestBookingContextResponse(booking, hasPlaceForGuest)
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
        documentKey: 'USA:AB123456',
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
