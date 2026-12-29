import { addDays, format } from 'date-fns';
import type {
  BookingDetailResponseDto,
  BookingResponseDto,
} from '../src/bookings/dto/booking-response.dto';
import type { LeadGuestResponseDto } from '../src/bookings/dto/lead-guest.dto';
import {
  addGuest,
  findBooking,
  GUEST_DETAILS,
  LEAD_GUEST,
} from './guest-registration-fixtures';
import { useCoordinatorTestContext } from './coordinator-fixtures';

const HOST_EMAIL = 'lead-guest-host@hostbot.test';

/** The lead guest's own details, a document no extra guest holds. */
const LEAD_DETAILS = {
  ...GUEST_DETAILS,
  surname: 'Nováková',
  givenNames: 'Jana',
  documentNumber: 'LEAD-001',
};

/**
 * The lead guest (ADR 0003): a required registration outside the extra
 * guests, the same person as the coordinator. The host and the coordinator
 * fill and correct it, but nobody releases it; the guest link never reaches
 * it. A suite of
 * its own, so it stays under the signup rate limit.
 */
describe('Booking lead guest (e2e)', () => {
  const context = useCoordinatorTestContext(HOST_EMAIL);
  const { setUp, coordinatorBooking, guestContext, waitForEmails } = context;

  it('is required on create, and one guest is the lead guest alone', async () => {
    const fixture = await setUp();
    const { accommodationId } = await findBooking(
      context.app(),
      fixture.bookingId,
    );
    const now = new Date();
    const booking = {
      checkIn: format(addDays(now, 30), 'yyyy-MM-dd'),
      checkOut: format(addDays(now, 35), 'yyyy-MM-dd'),
      guestCount: 1,
    };
    const create = (body: Record<string, unknown>) =>
      fixture.hostAgent
        .post(`/api/accommodations/${accommodationId.toString()}/bookings`)
        .send({ ...booking, ...body });

    for (const leadGuest of [
      undefined,
      null,
      'Jan Novák',
      { firstName: 'Jan' },
      { firstName: '   ', lastName: 'Novák' },
      { firstName: 'Jan', lastName: 'x'.repeat(101) },
      { firstName: 'x'.repeat(151), lastName: 'Novák' },
      { firstName: 'Jan', lastName: 'Novák', extra: true },
    ]) {
      expect((await create({ leadGuest })).status).toBe(400);
    }

    const created = await create({
      leadGuest: { firstName: ' Jan ', lastName: 'Novák' },
    });
    expect(created.status).toBe(201);

    const stored = await findBooking(
      context.app(),
      (created.body as BookingResponseDto).id,
    );
    expect(stored.guestCount).toBe(1);
    expect(stored.guestRegistrations).toHaveLength(0);
    expect(stored.leadGuest).toMatchObject({
      firstName: 'Jan',
      lastName: 'Novák',
      status: 'pending',
    });
  });

  it('is renamed by the host, never removed, and shown to the coordinator but not the guest', async () => {
    const fixture = await setUp();
    const path = `/api/bookings/${fixture.bookingId}`;
    const update = (body: Record<string, unknown>) =>
      fixture.hostAgent.patch(path).send(body);

    expect((await update({ leadGuest: null })).status).toBe(400);
    expect(
      (await update({ leadGuest: { firstName: '', lastName: 'Novák' } }))
        .status,
    ).toBe(400);
    // The same name, trimmed, is no change.
    expect(
      (
        await update({
          leadGuest: {
            firstName: ` ${LEAD_GUEST.firstName} `,
            lastName: 'Guest',
          },
        })
      ).status,
    ).toBe(400);

    const changed = await update({
      leadGuest: { firstName: 'Jana', lastName: ' Nováková ' },
    });
    expect(changed.status).toBe(200);
    const name = { firstName: 'Jana', lastName: 'Nováková' };
    expect((changed.body as BookingDetailResponseDto).leadGuest).toMatchObject({
      id: fixture.leadGuestId,
      ...name,
      status: 'pending',
    });

    const list = await fixture.hostAgent.get('/api/bookings').expect(200);
    expect((list.body as BookingResponseDto[])[0]?.leadGuest).toMatchObject(
      name,
    );
    expect((await coordinatorBooking(fixture)).leadGuest).toMatchObject({
      id: fixture.leadGuestId,
      ...name,
    });
    expect(await guestContext(fixture.guestAgent)).not.toHaveProperty(
      'leadGuest',
    );
  });

  it('is filled and corrected by the host, and never released', async () => {
    const fixture = await setUp();
    const path = `/api/bookings/${fixture.bookingId}/lead-guest`;

    const pending = await fixture.hostAgent.get(path).expect(200);
    expect(pending.body).toMatchObject({
      id: fixture.leadGuestId,
      ...LEAD_GUEST,
      status: 'pending',
    });
    expect(pending.body).not.toHaveProperty('details');

    const filled = await fixture.hostAgent
      .put(path)
      .send({ ...LEAD_DETAILS, expectedUpdatedAt: null })
      .expect(200);
    const lead = filled.body as LeadGuestResponseDto;
    expect(lead).toMatchObject({
      firstName: 'Jana',
      lastName: 'Nováková',
      status: 'submitted',
      author: 'host',
      details: { surname: 'Nováková', givenNames: 'Jana' },
    });

    // A draft based on the pending lead guest is stale now.
    await fixture.hostAgent
      .put(path)
      .send({ ...LEAD_DETAILS, expectedUpdatedAt: null })
      .expect(409);

    const corrected = await fixture.hostAgent
      .put(path)
      .send({
        ...LEAD_DETAILS,
        permanentHomeAddress: 'Brno',
        expectedUpdatedAt: lead.updatedAt,
      })
      .expect(200);
    expect(corrected.body).toMatchObject({
      status: 'submitted',
      submittedAt: lead.submittedAt,
      details: { permanentHomeAddress: 'Brno' },
    });

    const detail = await fixture.hostAgent
      .get(`/api/bookings/${fixture.bookingId}`)
      .expect(200);
    expect((detail.body as BookingDetailResponseDto).submittedGuestCount).toBe(
      1,
    );

    // There is no release: the host corrects the lead guest instead.
    await fixture.hostAgent.delete(`${path}/registration`).expect(404);
    expect((await fixture.hostAgent.get(path).expect(200)).body).toMatchObject({
      status: 'submitted',
    });

    // Reducing to one guest keeps the lead guest, with no extra guest
    // registered to stand in the way.
    const reduced = await fixture.hostAgent
      .patch(`/api/bookings/${fixture.bookingId}`)
      .send({ guestCount: 1 })
      .expect(200);
    expect(reduced.body).toMatchObject({
      guestCount: 1,
      guestRegistrations: [],
      leadGuest: { id: fixture.leadGuestId },
    });
  });

  it('is filled and corrected by the coordinator, who sees it in full', async () => {
    const fixture = await setUp();
    const path = '/api/public/coordinator/lead-guest';
    const agent = fixture.coordinatorAgent;

    expect((await agent.get(path).expect(200)).body).toMatchObject({
      ...LEAD_GUEST,
      status: 'pending',
    });

    const filled = await agent
      .put(path)
      .send({ ...LEAD_DETAILS, expectedUpdatedAt: null })
      .expect(200);
    const lead = filled.body as LeadGuestResponseDto;
    expect(lead).toMatchObject({
      firstName: 'Jana',
      lastName: 'Nováková',
      status: 'submitted',
      author: 'coordinator',
    });
    const [email] = await waitForEmails(1);
    expect(email?.text).toContain(
      "The coordinator has submitted the lead guest's registration (guest 1 of 2) (1 of 2 submitted in total)",
    );

    expect((await agent.get(path).expect(200)).body).toMatchObject({
      details: {
        surname: 'Nováková',
        documentNumber: LEAD_DETAILS.documentNumber,
      },
    });
    expect((await coordinatorBooking(fixture)).submittedGuestCount).toBe(1);

    await agent
      .put(path)
      .send({ ...LEAD_DETAILS, expectedUpdatedAt: null })
      .expect(409);
    await agent
      .put(path)
      .send({
        ...LEAD_DETAILS,
        givenNames: 'Jana Marie',
        expectedUpdatedAt: lead.updatedAt,
      })
      .expect(200);
    expect((await coordinatorBooking(fixture)).leadGuest).toMatchObject({
      firstName: 'Jana Marie',
    });

    // There is no release: the coordinator corrects the lead guest instead.
    await agent.delete(`${path}/registration`).expect(404);
    expect((await agent.get(path).expect(200)).body).toMatchObject({
      status: 'submitted',
    });

    // Revoked coordinator access is the uniform 404.
    await fixture.hostAgent
      .delete(`/api/bookings/${fixture.bookingId}/coordinator-access`)
      .expect(200);
    await agent.get(path).expect(404);
    await agent.put(path).send(LEAD_DETAILS).expect(404);
  });

  it('is never filled through the guest link, and shares document uniqueness with the extra guests', async () => {
    const fixture = await setUp();

    // The guest takes the one extra place; the pending lead guest is not
    // theirs to take, so the booking is then full.
    expect((await addGuest(fixture.guestAgent)).status).toBe(201);
    const [{ _id: extraGuestId }] = (
      await findBooking(context.app(), fixture.bookingId)
    ).guestRegistrations;
    const full = await addGuest(fixture.guestAgent, {
      documentNumber: 'OTHER-1',
    });
    expect(full.status).toBe(409);
    expect(full.body).toMatchObject({ code: 'BOOKING_FULL' });
    expect(
      (await findBooking(context.app(), fixture.bookingId)).leadGuest,
    ).toMatchObject({ status: 'pending' });

    // The lead guest can't take the extra guest's document, from either writer.
    for (const [agent, path] of [
      [fixture.coordinatorAgent, '/api/public/coordinator/lead-guest'],
      [fixture.hostAgent, `/api/bookings/${fixture.bookingId}/lead-guest`],
    ] as const) {
      const duplicate = await agent.put(path).send({
        ...LEAD_DETAILS,
        documentNumber: GUEST_DETAILS.documentNumber,
      });
      expect(duplicate.status).toBe(409);
      expect(duplicate.body).toMatchObject({ code: 'DUPLICATE_DOCUMENT' });
    }

    // Nor can an extra guest take the lead guest's.
    await fixture.coordinatorAgent
      .put('/api/public/coordinator/lead-guest')
      .send(LEAD_DETAILS)
      .expect(200);
    await fixture.hostAgent
      .delete(
        `/api/bookings/${fixture.bookingId}/guests/${extraGuestId.toString()}/registration`,
      )
      .expect(200);
    const taken = await addGuest(fixture.guestAgent, {
      documentNumber: 'lead 001',
    });
    expect(taken.status).toBe(409);
    expect(taken.body).toMatchObject({ code: 'DUPLICATE_DOCUMENT' });
  });
});
