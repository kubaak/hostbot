import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';

import type { BookingDocument } from '../src/bookings/schemas/booking.schema';
import type { GuestRegistrationResponseDto } from '../src/bookings/dto/guest-response.dto';
import { clearTestDatabase, createE2eApp } from './e2e-app';
import {
  addGuest,
  type BookingWithGuestLink,
  createBookingWithGuestLink,
  findBooking as findPersistedBooking,
  GUEST_DETAILS,
  openGuestLink,
  type TestAgent,
} from './guest-registration-fixtures';

interface Fixture extends BookingWithGuestLink {
  guestAgent: TestAgent;
  /** Where the host adds a registration. */
  hostGuestsPath: string;
}

/**
 * Concurrency preconditions (`expectedUpdatedAt`) on host guest registration
 * corrections, the guest count and document uniqueness on host writes, and
 * input limits that match the schema for both the host and the guest.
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

  function findBooking(id: string): Promise<BookingDocument> {
    return findPersistedBooking(app, id);
  }

  async function setUp(extraGuests = 1): Promise<Fixture> {
    const booking = await createBookingWithGuestLink(
      app,
      'preconditions@hostbot.test',
      { extraGuests },
    );
    const guestAgent = await openGuestLink(app, booking.rawGuestLinkToken);

    return {
      ...booking,
      guestAgent,
      hostGuestsPath: `/api/bookings/${booking.bookingId}/guests`,
    };
  }

  /** The ID and save time of the booking's first registration. */
  async function firstRegistration(
    bookingId: string,
  ): Promise<{ path: string; updatedAt: string }> {
    const [registration] = (await findBooking(bookingId)).guestRegistrations;
    assert(registration);

    return {
      path: `/api/bookings/${bookingId}/guests/${registration._id.toString()}`,
      updatedAt: registration.updatedAt.toISOString(),
    };
  }

  describe('public guest submissions', () => {
    it('rejects input the schema would refuse with 400', async () => {
      const fixture = await setUp();

      for (const invalid of [
        { documentNumber: '' },
        { surname: '   ' },
        { permanentHomeAddress: 'x'.repeat(501) },
        { visaNumber: 'x'.repeat(101) },
        { expectedUpdatedAt: null },
      ]) {
        expect((await addGuest(fixture.guestAgent, invalid)).status).toBe(400);
      }
    });
  });

  describe('host writes', () => {
    it('rejects a stale host draft with 409 and leaves the newer data intact', async () => {
      const fixture = await setUp();
      expect((await addGuest(fixture.guestAgent)).status).toBe(201);
      const { path, updatedAt } = await firstRegistration(fixture.bookingId);

      await fixture.hostAgent
        .put(path)
        .send({
          ...GUEST_DETAILS,
          surname: 'First',
          expectedUpdatedAt: updatedAt,
        })
        .expect(200);

      // A second draft, loaded before the first correction.
      const stale = await fixture.hostAgent.put(path).send({
        ...GUEST_DETAILS,
        surname: 'Stale',
        expectedUpdatedAt: updatedAt,
      });
      expect(stale.status).toBe(409);
      // A registration always has a save time, so null never matches.
      await fixture.hostAgent
        .put(path)
        .send({ ...GUEST_DETAILS, surname: 'Stale', expectedUpdatedAt: null })
        .expect(409);
      expect(
        (await findBooking(fixture.bookingId)).guestRegistrations[0].details
          .surname,
      ).toBe('First');
    });

    it('rejects a document another registration holds, with its code, on an add and a correction', async () => {
      const fixture = await setUp(2);
      expect((await addGuest(fixture.guestAgent)).status).toBe(201);
      const sameDocument = {
        ...GUEST_DETAILS,
        documentNumber: ` ${GUEST_DETAILS.documentNumber.toLowerCase()} `,
      };

      const added = await fixture.hostAgent
        .post(fixture.hostGuestsPath)
        .send(sameDocument);
      expect(added.status).toBe(409);
      expect(added.body).toMatchObject({ code: 'DUPLICATE_DOCUMENT' });

      const other = await fixture.hostAgent
        .post(fixture.hostGuestsPath)
        .send({ ...GUEST_DETAILS, documentNumber: 'OTHER1' })
        .expect(201);
      const corrected = await fixture.hostAgent
        .put(
          `${fixture.hostGuestsPath}/${(other.body as GuestRegistrationResponseDto).id}`,
        )
        .send(sameDocument);
      expect(corrected.status).toBe(409);
      expect(corrected.body).toMatchObject({ code: 'DUPLICATE_DOCUMENT' });
    });

    it('adds up to the guest count, and never lowers it below the registered guests', async () => {
      const fixture = await setUp(1);

      const added = await fixture.hostAgent
        .post(fixture.hostGuestsPath)
        .send(GUEST_DETAILS);
      expect(added.status).toBe(201);
      expect(added.body).toMatchObject({
        author: 'host',
        details: { surname: GUEST_DETAILS.surname },
      });

      const full = await fixture.hostAgent
        .post(fixture.hostGuestsPath)
        .send({ ...GUEST_DETAILS, documentNumber: 'OTHER1' });
      expect(full.status).toBe(409);
      expect(full.body).toMatchObject({ code: 'BOOKING_FULL' });

      const bookingPath = `/api/bookings/${fixture.bookingId}`;
      await fixture.hostAgent
        .patch(bookingPath)
        .send({ guestCount: 1 })
        .expect(409);
      // The removed way of choosing who stays is rejected outright.
      await fixture.hostAgent
        .patch(bookingPath)
        .send({ guestCount: 1, guestRegistrationIds: [] })
        .expect(400);

      // After a release, the guest count can come down.
      await fixture.hostAgent
        .delete(
          `${fixture.hostGuestsPath}/${(added.body as GuestRegistrationResponseDto).id}/registration`,
        )
        .expect(200);
      const reduced = await fixture.hostAgent
        .patch(bookingPath)
        .send({ guestCount: 1 })
        .expect(200);
      expect(reduced.body).toMatchObject({
        guestCount: 1,
        guestRegistrations: [],
      });
    });

    it('still corrects without a precondition, and rejects a malformed one', async () => {
      const fixture = await setUp();
      await fixture.hostAgent
        .post(fixture.hostGuestsPath)
        .send(GUEST_DETAILS)
        .expect(201);
      const { path } = await firstRegistration(fixture.bookingId);

      expect(
        (
          await fixture.hostAgent
            .put(path)
            .send({ ...GUEST_DETAILS, surname: 'Again' })
        ).status,
      ).toBe(200);
      expect(
        (
          await fixture.hostAgent
            .put(path)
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
        { expectedUpdatedAt: null },
      ]) {
        expect(
          (
            await fixture.hostAgent
              .post(fixture.hostGuestsPath)
              .send({ ...GUEST_DETAILS, ...invalid })
          ).status,
        ).toBe(400);
      }
      expect(
        (await findBooking(fixture.bookingId)).guestRegistrations,
      ).toHaveLength(0);
    });
  });
});
