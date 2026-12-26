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
      access: undefined,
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
      expect(result.checkIn).toBe('2026-08-10');
      expect(result.checkOut).toBe('2026-08-14');
      expect(result.status).toBe(BookingStatus.Open);
      expect(result.guestCount).toBe(3);
      expect(result.createdAt).toBe(booking.createdAt.toISOString());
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
  });

  describe('toCreateBookingResponse', () => {
    it('should include one-time coordinator token only when explicitly supplied', () => {
      const booking = createMockBooking();
      const rawToken = 'secret-coordinator-token';

      const result = mapper.toCreateBookingResponse(booking, rawToken);

      expect(result.coordinatorToken).toBe(rawToken);
      expect(result.id).toBe(booking._id.toString());
      expect(result.accommodationName).toBe('Test Apartment');
    });

    it('should not include coordinator token for normal booking responses', () => {
      const booking = createMockBooking();
      const result = mapper.toBookingResponse(booking);

      expect(result).not.toHaveProperty('coordinatorToken');
    });
  });

  describe('toCoordinatorBookingResponse', () => {
    it('should map booking without guest PII', () => {
      const now = new Date('2026-07-15');
      const expiresAt = new Date('2026-08-10T00:00:00.000Z');
      const slots = [
        createMockSlot({
          _id: new Types.ObjectId(),
          status: GuestRegistrationStatus.Pending,
          access: {
            tokenHash: 'guest-hash-1',
            issuedAt: new Date(),
            expiresAt,
          },
          details: {
            surname: 'Smith',
            givenNames: 'John',
            dateOfBirth: '1988-05-12',
            citizenshipCode: CitizenshipCode.USA,
            purposeCode: PurposeCode.Tourism,
            documentNumber: '123456',
            permanentHomeAddress: '123 Main St',
            hasPermanentResidenceInCzechRepublic: false,
          },
        }),
      ];
      const booking = createMockBooking({ guestRegistrations: slots });
      const result = mapper.toCoordinatorBookingResponse(booking, now);

      expect(result.bookingId).toBe(booking._id.toString());
      expect(result.accommodationName).toBe('Test Apartment');
      expect(result.checkIn).toBe('2026-08-10');
      expect(result.checkOut).toBe('2026-08-14');
      expect(result.guestCount).toBe(3);
      expect(result.guestRegistrations[0].status).toBe(
        GuestRegistrationStatus.Pending,
      );
      expect(result.guestRegistrations[0].hasActiveLink).toBe(true);
      // PII should not be exposed
      expect(result.guestRegistrations[0]).not.toHaveProperty('details');
    });

    it('should indicate hasActiveLink correctly', () => {
      const now = new Date('2026-09-15'); // After expiration

      const expiredSlot = createMockSlot({
        access: {
          tokenHash: 'expired-hash',
          issuedAt: new Date(),
          expiresAt: new Date('2026-08-10T00:00:00.000Z'),
        },
      });
      const booking = createMockBooking({ guestRegistrations: [expiredSlot] });
      const result = mapper.toCoordinatorBookingResponse(booking, now);

      expect(result.guestRegistrations[0].hasActiveLink).toBe(false);
    });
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

  describe('toPublicGuestRegistrationResponse', () => {
    const access = {
      tokenHash: 'hash',
      issuedAt: new Date(),
      expiresAt: new Date(Date.now() + 86_400_000),
    };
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

    it('hides guest-written details through a guest link', () => {
      const slot = createMockSlot({
        status: GuestRegistrationStatus.Submitted,
        author: RegistrationAuthor.Guest,
        access,
        details,
      });

      const result = mapper.toPublicGuestRegistrationResponse(
        createMockBooking(),
        slot,
      );

      expect(result.details).toBeUndefined();
      expect(result.detailsHidden).toBe(true);
    });

    it('hides details without a recorded author', () => {
      const slot = createMockSlot({
        status: GuestRegistrationStatus.Submitted,
        access,
        details,
      });

      const result = mapper.toPublicGuestRegistrationResponse(
        createMockBooking(),
        slot,
      );

      expect(result.details).toBeUndefined();
      expect(result.detailsHidden).toBe(true);
    });

    it.each([RegistrationAuthor.Coordinator, RegistrationAuthor.Host])(
      'shows %s-written details through a guest link',
      (author) => {
        const slot = createMockSlot({
          status: GuestRegistrationStatus.Submitted,
          author,
          access,
          details,
        });

        const result = mapper.toPublicGuestRegistrationResponse(
          createMockBooking(),
          slot,
        );

        expect(result.details).toBeDefined();
        expect(result.detailsHidden).toBe(false);
      },
    );

    it('leaves hidden details out of a guest write response too', () => {
      const slot = createMockSlot({
        status: GuestRegistrationStatus.Submitted,
        author: RegistrationAuthor.Guest,
        access,
        details,
      });

      const throughLink = mapper.toGuestRegistrationResponse(slot, {
        throughGuestLink: true,
      });
      const forHost = mapper.toGuestRegistrationResponse(slot);

      expect(throughLink.details).toBeUndefined();
      expect(throughLink.detailsHidden).toBe(true);
      expect(forHost.details).toBeDefined();
      expect(forHost.author).toBe(RegistrationAuthor.Guest);
    });

    it('should expose details only when status is Submitted', () => {
      const booking = createMockBooking();

      const submittedSlot = createMockSlot({
        status: GuestRegistrationStatus.Submitted,
        author: RegistrationAuthor.Coordinator,
        access,
        details,
      });
      const pendingSlot = createMockSlot({
        status: GuestRegistrationStatus.Pending,
        details,
      });

      const submittedResult = mapper.toPublicGuestRegistrationResponse(
        booking,
        submittedSlot,
      );
      const pendingResult = mapper.toPublicGuestRegistrationResponse(
        booking,
        pendingSlot,
      );

      expect(submittedResult.details).toBeDefined();
      expect(pendingResult.details).toBeUndefined();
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

      const result = mapper.toGuestDetailsResponse(details);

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
