import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { Model, Types } from 'mongoose';

import { BookingRepository } from '../src/bookings/repositories/booking.repository';
import { GuestSlotService } from '../src/bookings/services/guest-slot.service';
import { getModelToken } from '@nestjs/mongoose';
import {
  Booking,
  type BookingDocument,
} from '../src/bookings/schemas/booking.schema';
import { hashToken } from '../src/common/utilities/token.utils';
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
}

/**
 * Guest submissions racing for pending registrations, document uniqueness
 * under races, and the atomic filter that settles them. A separate suite
 * from the write preconditions, so each stays under the signup rate limit.
 */
describe('Guest registration submissions (e2e)', () => {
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
      'submissions@hostbot.test',
      { extraGuests },
    );
    const guestAgent = await openGuestLink(app, booking.rawGuestLinkToken);

    return { ...booking, guestAgent };
  }

  describe('submissions', () => {
    it('gives the last pending registration to exactly one of two racing guests', async () => {
      const fixture = await setUp(1);
      const other = await openGuestLink(app, fixture.rawGuestLinkToken);

      const responses = await Promise.all([
        addGuest(fixture.guestAgent),
        addGuest(other, { documentNumber: 'OTHER1' }),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      const loser = responses.find(({ status }) => status === 409);
      expect(loser?.body).toMatchObject({ code: 'BOOKING_FULL' });

      const stored = (await findBooking(fixture.bookingId)).guestRegistrations;
      expect(stored).toHaveLength(1);
      expect(stored[0].status).toBe('submitted');
    });

    it('lets several racing guests each fill their own registration', async () => {
      const fixture = await setUp(4);
      const agents = await Promise.all(
        [0, 1, 2, 3].map(() => openGuestLink(app, fixture.rawGuestLinkToken)),
      );

      const responses = await Promise.all(
        agents.map((agent, index) =>
          addGuest(agent, { documentNumber: `DOC${index}` }),
        ),
      );

      expect(responses.map(({ status }) => status)).toEqual([
        201, 201, 201, 201,
      ]);
      const stored = (await findBooking(fixture.bookingId)).guestRegistrations;
      expect(
        stored.map(({ details }) => details?.documentNumber).sort(),
      ).toEqual(['DOC0', 'DOC1', 'DOC2', 'DOC3']);
    });

    it('stores one of two racing saves of the same document', async () => {
      const fixture = await setUp(2);
      const other = await openGuestLink(app, fixture.rawGuestLinkToken);

      const responses = await Promise.all([
        addGuest(fixture.guestAgent, { documentNumber: 'SAME-1' }),
        addGuest(other, { documentNumber: 'same 1' }),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      expect(
        responses.find(({ status }) => status === 409)?.body,
      ).toMatchObject({ code: 'DUPLICATE_DOCUMENT' });
      expect(
        (await findBooking(fixture.bookingId)).guestRegistrations.map(
          ({ status }) => status,
        ),
      ).toEqual(['submitted', 'pending']);
    });

    it('refuses a document held by a registration saved before document keys existed', async () => {
      const fixture = await setUp(2);
      expect(
        (await addGuest(fixture.guestAgent, { documentNumber: 'ab-12 34' }))
          .status,
      ).toBe(201);
      // Older registrations were stored without the key.
      await app
        .get<Model<Booking>>(getModelToken(Booking.name), { strict: false })
        .updateOne(
          { _id: new Types.ObjectId(fixture.bookingId) },
          { $unset: { 'guestRegistrations.$[].details.documentKey': '' } },
        );
      const other = await openGuestLink(app, fixture.rawGuestLinkToken);

      const response = await addGuest(other, { documentNumber: 'AB1234' });

      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({ code: 'DUPLICATE_DOCUMENT' });
    });

    it('does not submit through the atomic filter when another registration holds the document', async () => {
      // A save racing between the service's read and its update is only
      // caught by the filter, so exercise it against MongoDB directly.
      const fixture = await setUp(2);
      expect((await addGuest(fixture.guestAgent)).status).toBe(201);

      const slotService = app.get(GuestSlotService);
      const result = await app.get(BookingRepository).submitGuestRegistration(
        hashToken(fixture.rawGuestLinkToken),
        new Types.ObjectId(fixture.guestIds[1]),
        slotService.createGuestDetails({
          ...GUEST_DETAILS,
          documentNumber: GUEST_DETAILS.documentNumber.toLowerCase(),
        }),
        new Date(),
      );

      expect(result).toBeNull();
      expect(
        (await findBooking(fixture.bookingId)).guestRegistrations[1].status,
      ).toBe('pending');
    });
  });
});
