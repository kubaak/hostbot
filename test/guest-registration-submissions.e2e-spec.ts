import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';

import { BookingRepository } from '../src/bookings/repositories/booking.repository';
import { GuestSlotService } from '../src/bookings/services/guest-slot.service';
import type { BookingDocument } from '../src/bookings/schemas/booking.schema';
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
 * Guest submissions racing for the places under the guest count, document
 * uniqueness under races, and the atomic filter that settles them. A separate suite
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
    it('gives the last place to exactly one of two racing guests', async () => {
      const fixture = await setUp(1);
      const other = await openGuestLink(app, fixture.rawGuestLinkToken);

      const responses = await Promise.all([
        addGuest(fixture.guestAgent),
        addGuest(other, { documentNumber: 'OTHER1' }),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
      const loser = responses.find(({ status }) => status === 409);
      expect(loser?.body).toMatchObject({ code: 'BOOKING_FULL' });

      expect(
        (await findBooking(fixture.bookingId)).guestRegistrations,
      ).toHaveLength(1);
    });

    it('lets several racing guests each add their own registration, never more than the guest count', async () => {
      const fixture = await setUp(4);
      const agents = await Promise.all(
        [0, 1, 2, 3, 4, 5].map(() =>
          openGuestLink(app, fixture.rawGuestLinkToken),
        ),
      );

      const responses = await Promise.all(
        agents.map((agent, index) =>
          addGuest(agent, { documentNumber: `DOC${index}` }),
        ),
      );

      const statuses = responses.map(({ status }) => status);
      expect(statuses.filter((status) => status === 201)).toHaveLength(4);
      expect(statuses.filter((status) => status === 409)).toHaveLength(2);
      const stored = (await findBooking(fixture.bookingId)).guestRegistrations;
      expect(stored).toHaveLength(4);
      expect(
        new Set(stored.map(({ details }) => details.documentNumber)).size,
      ).toBe(4);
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
        (await findBooking(fixture.bookingId)).guestRegistrations,
      ).toHaveLength(1);
    });

    it('adds nothing through the atomic filter once the booking is full', async () => {
      // A submission racing between another one's read and its update is
      // only caught by the filter, so exercise it against MongoDB directly.
      const fixture = await setUp(1);
      expect((await addGuest(fixture.guestAgent)).status).toBe(201);

      const result = await app
        .get(BookingRepository)
        .addGuestRegistrationByGuest(
          hashToken(fixture.rawGuestLinkToken),
          app.get(GuestSlotService).createGuestDetails({
            ...GUEST_DETAILS,
            documentNumber: 'OTHER1',
          }),
          new Date(),
        );

      expect(result).toBeNull();
      expect(
        (await findBooking(fixture.bookingId)).guestRegistrations,
      ).toHaveLength(1);
    });

    it('adds nothing through the atomic filter when another registration holds the document', async () => {
      const fixture = await setUp(2);
      expect((await addGuest(fixture.guestAgent)).status).toBe(201);

      const slotService = app.get(GuestSlotService);
      const result = await app
        .get(BookingRepository)
        .addGuestRegistrationByGuest(
          hashToken(fixture.rawGuestLinkToken),
          slotService.createGuestDetails({
            ...GUEST_DETAILS,
            documentNumber: GUEST_DETAILS.documentNumber.toLowerCase(),
          }),
          new Date(),
        );

      expect(result).toBeNull();
      expect(
        (await findBooking(fixture.bookingId)).guestRegistrations,
      ).toHaveLength(1);
    });
  });
});
