import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { addDays, format } from 'date-fns';
import { Types } from 'mongoose';
import request from 'supertest';

import { BookingRepository } from '../src/bookings/repositories/booking.repository';
import type { BookingDocument } from '../src/bookings/schemas/booking.schema';
import type { RegenerateGuestTokenResponseDto } from '../src/bookings/dto/coordinator.dto';
import type {
  GuestRegistrationResponseDto,
  PublicGuestRegistrationResponseDto,
} from '../src/bookings/dto/guest-response.dto';
import type { CreateBookingResponseDto } from '../src/bookings/dto/booking-response.dto';
import type { AccommodationResponseDto } from '../src/accommodations/dto/accommodation-response.dto';
import { hashToken } from '../src/common/utilities/token.utils';
import { clearTestDatabase, createE2eApp, getConnection } from './e2e-app';

const GUEST_DETAILS = {
  surname: 'Novak',
  givenNames: 'Jan',
  dateOfBirth: '1990-05-12',
  citizenshipCode: 'CZE',
  purposeCode: '10',
  documentNumber: 'AB123456',
  permanentHomeAddress: 'Prague, Czech Republic',
  hasPermanentResidenceInCzechRepublic: true,
  isBusinessStay: false,
};

type TestAgent = ReturnType<typeof request.agent>;

interface Fixture {
  hostAgent: TestAgent;
  guestAgent: TestAgent;
  bookingId: string;
  guestId: string;
  rawGuestToken: string;
  hostGuestPath: string;
}

/**
 * Concurrency preconditions (`expectedUpdatedAt`) on guest registration
 * writes, and input limits that match the schema for both actors.
 */
describe('Guest registration write preconditions (e2e)', () => {
  let app: INestApplication<Server>;

  beforeAll(async () => {
    app = await createE2eApp();
  });

  beforeEach(async () => {
    await clearTestDatabase(app);
  });

  afterAll(async () => {
    await clearTestDatabase(app);
    await app.close();
  });

  async function findBooking(id: string): Promise<BookingDocument> {
    const booking = await getConnection(app)
      .collection<BookingDocument>('bookings')
      .findOne({ _id: new Types.ObjectId(id) });
    assert(booking);
    return booking;
  }

  async function setUp(): Promise<Fixture> {
    const server = app.getHttpServer();
    const hostAgent = request.agent(server);
    const guestAgent = request.agent(server);
    const credentials = {
      email: 'preconditions@hostomat.test',
      password: 'SecurePassword123!',
    };

    expect(
      (
        await hostAgent
          .post('/api/auth/signup')
          .send({ ...credentials, displayName: 'Host' })
      ).status,
    ).toBe(201);
    expect(
      (await hostAgent.post('/api/auth/signin').send(credentials)).status,
    ).toBe(200);

    const accommodation = await hostAgent
      .post('/api/accommodations')
      .send({ name: 'Apartment', timeZone: 'Europe/Prague' });
    expect(accommodation.status).toBe(201);
    const accommodationId = (accommodation.body as AccommodationResponseDto).id;

    const now = new Date();
    const booking = await hostAgent
      .post(`/api/accommodations/${accommodationId}/bookings`)
      .send({
        checkIn: format(addDays(now, 30), 'yyyy-MM-dd'),
        checkOut: format(addDays(now, 35), 'yyyy-MM-dd'),
        guestCount: 1,
      });
    expect(booking.status).toBe(201);
    const bookingId = (booking.body as CreateBookingResponseDto).id;

    const guestId = (
      await findBooking(bookingId)
    ).guestRegistrations[0]._id.toString();
    const hostGuestPath = `/api/bookings/${bookingId}/guests/${guestId}`;

    const token = await hostAgent.post(`${hostGuestPath}/token`);
    expect(token.status).toBe(200);
    const rawGuestToken = (token.body as RegenerateGuestTokenResponseDto)
      .guestToken;

    expect(
      (
        await guestAgent
          .post('/api/public/sessions/guest')
          .set('Authorization', `Bearer ${rawGuestToken}`)
      ).status,
    ).toBe(200);

    return {
      hostAgent,
      guestAgent,
      bookingId,
      guestId,
      rawGuestToken,
      hostGuestPath,
    };
  }

  function guestSave(fixture: Fixture, body: Record<string, unknown>) {
    return fixture.guestAgent
      .put('/api/public/guest-registration')
      .send({ ...GUEST_DETAILS, guestId: fixture.guestId, ...body });
  }

  describe('public guest writes', () => {
    it('accepts null for a first save, then rejects null once the slot was saved', async () => {
      const fixture = await setUp();

      const first = await guestSave(fixture, { expectedUpdatedAt: null });
      expect(first.status).toBe(200);
      const { updatedAt } = first.body as GuestRegistrationResponseDto;
      assert(updatedAt);

      const read = await fixture.guestAgent.get(
        '/api/public/guest-registration',
      );
      expect((read.body as PublicGuestRegistrationResponseDto).updatedAt).toBe(
        updatedAt,
      );

      const before = await findBooking(fixture.bookingId);
      const stale = await guestSave(fixture, {
        expectedUpdatedAt: null,
        surname: 'Overwrite',
      });
      expect(stale.status).toBe(409);

      const after = await findBooking(fixture.bookingId);
      expect(after.__v).toBe(before.__v);
      expect(after.guestRegistrations[0].details?.surname).toBe('Novak');

      const current = await guestSave(fixture, {
        expectedUpdatedAt: updatedAt,
        surname: 'Corrected',
      });
      expect(current.status).toBe(200);
    });

    it('still saves without a precondition, for existing API clients', async () => {
      const fixture = await setUp();

      expect((await guestSave(fixture, {})).status).toBe(200);
      expect((await guestSave(fixture, { surname: 'Again' })).status).toBe(200);
    });

    it('rejects a malformed precondition with 400', async () => {
      const fixture = await setUp();

      expect(
        (await guestSave(fixture, { expectedUpdatedAt: 'yesterday' })).status,
      ).toBe(400);
    });

    it('rejects input the schema would refuse with 400', async () => {
      const fixture = await setUp();

      for (const invalid of [
        { documentNumber: '' },
        { surname: '   ' },
        { permanentHomeAddress: 'x'.repeat(501) },
        { visaNumber: 'x'.repeat(101) },
      ]) {
        expect((await guestSave(fixture, invalid)).status).toBe(400);
      }
    });
  });

  describe('atomic guest update filter', () => {
    // A write racing between the service's read and its update is only
    // caught by the filter, so exercise it against MongoDB directly.
    async function updateDirectly(
      fixture: Fixture,
      expectedUpdatedAt: Date | null | undefined,
      surname: string,
    ) {
      return app
        .get(BookingRepository)
        .updateGuestRegistrationByToken(
          new Types.ObjectId(fixture.bookingId),
          hashToken(fixture.rawGuestToken),
          new Types.ObjectId(fixture.guestId),
          { ...GUEST_DETAILS, surname },
          new Date(),
          expectedUpdatedAt,
        );
    }

    it('does not submit a pending slot when the precondition expects an earlier save', async () => {
      const fixture = await setUp();

      expect(
        await updateDirectly(fixture, new Date('2026-01-01'), 'Stale'),
      ).toBeNull();

      const slot = (await findBooking(fixture.bookingId)).guestRegistrations[0];
      expect(slot.details).toBeUndefined();
      expect(slot.updatedAt).toBeUndefined();
    });

    it('does not overwrite a submitted slot whose save time moved on', async () => {
      const fixture = await setUp();
      expect(await updateDirectly(fixture, null, 'First')).not.toBeNull();
      const { updatedAt } = (await findBooking(fixture.bookingId))
        .guestRegistrations[0];
      assert(updatedAt);

      expect(await updateDirectly(fixture, null, 'Stale null')).toBeNull();
      expect(
        await updateDirectly(
          fixture,
          new Date(updatedAt.getTime() - 1),
          'Stale date',
        ),
      ).toBeNull();
      expect(
        (await findBooking(fixture.bookingId)).guestRegistrations[0].details
          ?.surname,
      ).toBe('First');

      expect(
        await updateDirectly(fixture, updatedAt, 'Current'),
      ).not.toBeNull();
      expect(
        (await findBooking(fixture.bookingId)).guestRegistrations[0].details
          ?.surname,
      ).toBe('Current');
    });

    it('skips the check when no precondition is given', async () => {
      const fixture = await setUp();
      expect(await updateDirectly(fixture, null, 'First')).not.toBeNull();
      expect(
        await updateDirectly(fixture, undefined, 'Unconditional'),
      ).not.toBeNull();
    });
  });

  describe('host writes', () => {
    it('rejects a stale host draft with 409 and leaves the guest data intact', async () => {
      const fixture = await setUp();
      const guestSaved = await guestSave(fixture, { expectedUpdatedAt: null });
      const { updatedAt } = guestSaved.body as GuestRegistrationResponseDto;

      // The host page loaded before the guest submitted.
      const stale = await fixture.hostAgent
        .put(fixture.hostGuestPath)
        .send({ ...GUEST_DETAILS, surname: 'Host', expectedUpdatedAt: null });
      expect(stale.status).toBe(409);
      expect(
        (await findBooking(fixture.bookingId)).guestRegistrations[0].details
          ?.surname,
      ).toBe('Novak');

      const current = await fixture.hostAgent.put(fixture.hostGuestPath).send({
        ...GUEST_DETAILS,
        surname: 'Host',
        expectedUpdatedAt: updatedAt,
      });
      expect(current.status).toBe(200);
    });

    it('still saves without a precondition, and rejects a malformed one', async () => {
      const fixture = await setUp();

      expect(
        (await fixture.hostAgent.put(fixture.hostGuestPath).send(GUEST_DETAILS))
          .status,
      ).toBe(200);
      expect(
        (
          await fixture.hostAgent
            .put(fixture.hostGuestPath)
            .send({ ...GUEST_DETAILS, expectedUpdatedAt: 'yesterday' })
        ).status,
      ).toBe(400);
    });

    it('rejects input the schema would refuse with 400, not a failed save', async () => {
      const fixture = await setUp();

      // The GuestDetails schema has always enforced these limits, so stored
      // registrations meet them; the DTO must too, or the save would 500.
      for (const invalid of [
        { documentNumber: '' },
        { surname: '   ' },
        { permanentHomeAddress: 'x'.repeat(501) },
        { visaNumber: 'x'.repeat(101) },
      ]) {
        expect(
          (
            await fixture.hostAgent
              .put(fixture.hostGuestPath)
              .send({ ...GUEST_DETAILS, ...invalid })
          ).status,
        ).toBe(400);
      }
      expect(
        (await findBooking(fixture.bookingId)).guestRegistrations[0].details,
      ).toBeUndefined();
    });
  });
});
