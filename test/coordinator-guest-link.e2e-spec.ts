import { addGuest, findBooking } from './guest-registration-fixtures';
import { useCoordinatorTestContext } from './coordinator-fixtures';

const HOST_EMAIL = 'coordinator-link-host@hostbot.test';

/**
 * The coordinator's side of the shared guest link: regenerating and
 * revoking it, releasing a registration, and document uniqueness
 * (ADR 0002). A separate suite from the coordinator's registration writes,
 * so each stays under the signup rate limit.
 */
describe('Coordinator guest link and release (e2e)', () => {
  const context = useCoordinatorTestContext(HOST_EMAIL);
  const {
    setUp,
    guestSubmit,
    registrationPath,
    coordinatorAdd,
    coordinatorBooking,
    coordinatorSlot,
    guestContext,
  } = context;

  it('regenerates the guest link: the old one adds no guests, submitted registrations stay', async () => {
    const fixture = await setUp(2);
    await guestSubmit(fixture, { surname: 'Kept' });

    await fixture.coordinatorAgent
      .post('/api/public/coordinator/guest-link')
      .expect(200);

    expect((await coordinatorBooking(fixture)).hasActiveGuestLink).toBe(true);
    expect(
      (await fixture.guestAgent.get('/api/public/guest/booking')).status,
    ).toBe(404);
    expect(
      (await addGuest(fixture.guestAgent, { documentNumber: 'NEW2' })).status,
    ).toBe(404);
    expect(
      (await coordinatorSlot(fixture, fixture.submittedGuestId!)).surname,
    ).toBe('Kept');
    expect(
      (
        await fixture.guestAgent
          .post('/api/public/sessions/guest')
          .set('Authorization', `Bearer ${fixture.rawGuestLinkToken}`)
      ).status,
    ).toBe(404);
  });

  it('revokes the guest link', async () => {
    const fixture = await setUp();

    await fixture.coordinatorAgent
      .delete('/api/public/coordinator/guest-link')
      .expect(200);

    expect((await coordinatorBooking(fixture)).hasActiveGuestLink).toBe(false);
    expect((await addGuest(fixture.guestAgent)).status).toBe(404);
    expect(
      (
        await fixture.coordinatorAgent.delete(
          '/api/public/coordinator/guest-link',
        )
      ).status,
    ).toBe(404);
  });

  it('releases a registration unseen, freeing its place so the guest can submit again', async () => {
    const fixture = await setUp();
    await guestSubmit(fixture, { surname: 'Twice' });
    const guestId = fixture.submittedGuestId!;
    expect((await guestContext(fixture.guestAgent)).newGuests).toBe('full');

    const released = await fixture.coordinatorAgent.delete(
      registrationPath(guestId),
    );
    expect(released.status).toBe(200);
    expect(JSON.stringify(released.body)).not.toContain('Twice');

    expect(
      (await findBooking(context.app(), fixture.bookingId)).guestRegistrations,
    ).toHaveLength(0);
    expect((await coordinatorBooking(fixture)).guestRegistrations).toEqual([]);
    expect((await guestContext(fixture.guestAgent)).newGuests).toBe(
      'available',
    );

    // The same document again: the release freed it as well. The new
    // submission is a new registration.
    expect((await addGuest(fixture.guestAgent)).status).toBe(201);
    const [resubmitted] = (await findBooking(context.app(), fixture.bookingId))
      .guestRegistrations;
    expect(resubmitted._id.toString()).not.toBe(guestId);

    // A released registration is gone: there's nothing left to release.
    expect(
      (await fixture.coordinatorAgent.delete(registrationPath(guestId))).status,
    ).toBe(404);
  });

  it('refuses a document the booking already holds, however it is typed, with its code', async () => {
    const fixture = await setUp(2);
    await guestSubmit(fixture, { documentNumber: 'AB-123 456' });

    const write = await coordinatorAdd(fixture, { documentNumber: 'ab123456' });

    expect(write.status).toBe(409);
    expect(write.body).toMatchObject({ code: 'DUPLICATE_DOCUMENT' });
    expect(
      (await findBooking(context.app(), fixture.bookingId)).guestRegistrations,
    ).toHaveLength(1);
  });
});
