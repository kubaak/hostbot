import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';

import type { BookingDocument } from '../src/bookings/schemas/booking.schema';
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
  hostGuestPath: string;
}

/**
 * Concurrency preconditions (`expectedUpdatedAt`) on host guest registration
 * writes, document uniqueness on host writes, and input limits that match
 * the schema for both the host and the guest.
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
      hostGuestPath: `/api/bookings/${booking.bookingId}/guests/${booking.guestIds[0]}`,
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
    it('rejects a stale host draft with 409 and leaves the guest data intact', async () => {
      const fixture = await setUp();
      expect((await addGuest(fixture.guestAgent)).status).toBe(201);
      const { updatedAt } = (await findBooking(fixture.bookingId))
        .guestRegistrations[0];
      assert(updatedAt);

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
        expectedUpdatedAt: updatedAt.toISOString(),
      });
      expect(current.status).toBe(200);
    });

    it('rejects a document another registration holds, with its code', async () => {
      const fixture = await setUp(2);
      expect((await addGuest(fixture.guestAgent)).status).toBe(201);

      const duplicate = await fixture.hostAgent
        .put(`/api/bookings/${fixture.bookingId}/guests/${fixture.guestIds[1]}`)
        .send({
          ...GUEST_DETAILS,
          documentNumber: ` ${GUEST_DETAILS.documentNumber.toLowerCase()} `,
        });

      expect(duplicate.status).toBe(409);
      expect(duplicate.body).toMatchObject({ code: 'DUPLICATE_DOCUMENT' });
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
