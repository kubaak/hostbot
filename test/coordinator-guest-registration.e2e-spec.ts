import type { GuestRegistrationResponseDto } from '../src/bookings/dto/guest-response.dto';
import type { GuestLinkTokenResponseDto } from '../src/bookings/dto/coordinator.dto';
import {
  addGuest,
  findBooking,
  GUEST_DETAILS,
  openGuestLink,
} from './guest-registration-fixtures';
import { useCoordinatorTestContext } from './coordinator-fixtures';

const HOST_EMAIL = 'coordinator-fills-host@hostbot.test';

/**
 * Coordinators fill in guest registrations for guests who can't. Of
 * guest-written details they see only the guest's name: not the rest on
 * their own routes, and nothing through the guest link they hold, which
 * never reads a registration back (ADR 0001, ADR 0002).
 */
describe('Coordinator guest registration (e2e)', () => {
  const context = useCoordinatorTestContext(HOST_EMAIL);
  const {
    setUp,
    guestSubmit,
    hostWrite,
    waitForEmails,
    registrationPath,
    coordinatorBooking,
    coordinatorSlot,
    guestContext,
  } = context;

  it('fills in a pending registration as a submission, and notifies the host', async () => {
    const fixture = await setUp();
    const [guestId] = fixture.guestIds;

    const write = await fixture.coordinatorAgent
      .put(registrationPath(guestId))
      .send({ ...GUEST_DETAILS, expectedUpdatedAt: null });

    expect(write.status).toBe(200);
    const body = write.body as GuestRegistrationResponseDto;
    expect(body.status).toBe('submitted');
    expect(body.author).toBe('coordinator');
    expect(body.details?.surname).toBe(GUEST_DETAILS.surname);

    const read = await fixture.coordinatorAgent.get(registrationPath(guestId));
    expect(read.status).toBe(200);
    expect(
      (read.body as GuestRegistrationResponseDto).details?.documentNumber,
    ).toBe(GUEST_DETAILS.documentNumber);

    const [email] = await waitForEmails(1);
    expect(email.text).toContain(
      'The coordinator has submitted the registration of guest 1 of 1',
    );
  });

  it('emails the host a correction when the coordinator corrects details it entered', async () => {
    const fixture = await setUp();
    const path = registrationPath(fixture.guestIds[0]);
    await fixture.coordinatorAgent.put(path).send(GUEST_DETAILS).expect(200);
    await waitForEmails(1);

    await fixture.coordinatorAgent
      .put(path)
      .send({ ...GUEST_DETAILS, surname: 'Corrected' })
      .expect(200);

    const [, correction] = await waitForEmails(2);
    expect(correction.subject).toBe(
      `Guest registration corrected for Apartment, ${fixture.stay}`,
    );
    expect(correction.text).toContain(
      'The coordinator has corrected the registration of guest 1 of 1 (1 of 1 submitted in total)',
    );
  });

  it('shows the coordinator only the name of guest-written details, and replaces them only with the flag', async () => {
    const fixture = await setUp();
    await guestSubmit(fixture, {
      surname: 'GuestOwn',
      givenNames: 'Anna',
      documentNumber: 'SECRET1',
      permanentHomeAddress: 'Hidden Street 1',
    });
    const guestId = fixture.submittedGuestId!;

    const slot = await coordinatorSlot(fixture, guestId);
    expect(slot.author).toBe('guest');
    expect(slot.surname).toBe('GuestOwn');
    expect(slot.givenNames).toBe('Anna');
    const everything = JSON.stringify(await coordinatorBooking(fixture));
    expect(everything).not.toContain('SECRET1');
    expect(everything).not.toContain('Hidden Street 1');

    const read = await fixture.coordinatorAgent.get(registrationPath(guestId));
    expect(read.status).toBe(404);
    expect(JSON.stringify(read.body)).not.toContain('SECRET1');

    const withoutFlag = await fixture.coordinatorAgent
      .put(registrationPath(guestId))
      .send({ ...GUEST_DETAILS, surname: 'Replaced' });
    expect(withoutFlag.status).toBe(409);

    const replaced = await fixture.coordinatorAgent
      .put(registrationPath(guestId))
      .send({
        ...GUEST_DETAILS,
        surname: 'Replaced',
        replaceGuestDetails: true,
        expectedUpdatedAt: slot.updatedAt,
      });
    expect(replaced.status).toBe(200);
    expect((replaced.body as GuestRegistrationResponseDto).author).toBe(
      'coordinator',
    );
  });

  it('rejects a replacement based on an older version of the guest details', async () => {
    const fixture = await setUp();
    await guestSubmit(fixture);
    const guestId = fixture.submittedGuestId!;
    const { updatedAt } = await coordinatorSlot(fixture, guestId);
    // A host correction keeps the guest as author but moves the save time.
    await hostWrite(fixture, { surname: 'Newer' });

    const replaced = await fixture.coordinatorAgent
      .put(registrationPath(guestId))
      .send({
        ...GUEST_DETAILS,
        replaceGuestDetails: true,
        expectedUpdatedAt: updatedAt,
      });

    expect(replaced.status).toBe(409);
    expect(
      (await findBooking(context.app(), fixture.bookingId))
        .guestRegistrations[0].details?.surname,
    ).toBe('Newer');
  });

  it('leaves a registration the coordinator filled in out of reach of a new guest', async () => {
    const fixture = await setUp();
    await fixture.coordinatorAgent
      .put(registrationPath(fixture.guestIds[0]))
      .send(GUEST_DETAILS)
      .expect(200);

    const response = await addGuest(fixture.guestAgent, {
      documentNumber: 'OTHER1',
    });

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({ code: 'BOOKING_FULL' });
    expect((await guestContext(fixture.guestAgent)).newGuests).toBe('full');
  });

  it("keeps a guest's registration guest-written after a host correction", async () => {
    const fixture = await setUp();
    await guestSubmit(fixture);
    await hostWrite(fixture, { surname: 'HostFix' });
    const guestId = fixture.submittedGuestId!;

    expect((await coordinatorSlot(fixture, guestId)).author).toBe('guest');
    expect(
      (await fixture.coordinatorAgent.get(registrationPath(guestId))).status,
    ).toBe(404);
  });

  it('shows details the host filled in to the coordinator', async () => {
    const fixture = await setUp();
    await hostWrite(fixture, { surname: 'HostFilled' });

    const read = await fixture.coordinatorAgent.get(
      registrationPath(fixture.guestIds[0]),
    );

    expect(read.status).toBe(200);
    const body = read.body as GuestRegistrationResponseDto;
    expect(body.author).toBe('host');
    expect(body.details?.surname).toBe('HostFilled');
  });

  it("never shows a guest's details through the guest link the coordinator holds", async () => {
    const fixture = await setUp(2);
    await guestSubmit(fixture, { surname: 'Secret' });

    const link = await fixture.coordinatorAgent.post(
      '/api/public/coordinator/guest-link',
    );
    expect(link.status).toBe(200);
    const coordinatorAsGuest = await openGuestLink(
      context.app(),
      (link.body as GuestLinkTokenResponseDto).guestLinkToken,
    );

    const read = await guestContext(coordinatorAsGuest);
    expect(read.newGuests).toBe('available');
    expect(JSON.stringify(read)).not.toContain('Secret');

    // The guest link has no route that reads or corrects a registration.
    const guestRegistrationPath = `/api/public/guest/registrations/${fixture.submittedGuestId!}`;
    expect((await coordinatorAsGuest.get(guestRegistrationPath)).status).toBe(
      404,
    );
    expect(
      (
        await coordinatorAsGuest
          .put(guestRegistrationPath)
          .send({ ...GUEST_DETAILS, surname: 'Hijack' })
      ).status,
    ).toBe(404);
    expect(
      (await findBooking(context.app(), fixture.bookingId))
        .guestRegistrations[0].details?.surname,
    ).toBe('Secret');
  });

  it('is the uniform 404 after the host revokes coordinator access', async () => {
    const fixture = await setUp();
    await fixture.hostAgent
      .delete(`/api/bookings/${fixture.bookingId}/coordinator-access`)
      .expect(200);

    const write = await fixture.coordinatorAgent
      .put(registrationPath(fixture.guestIds[0]))
      .send(GUEST_DETAILS);

    expect(write.status).toBe(404);
    expect(
      (await findBooking(context.app(), fixture.bookingId))
        .guestRegistrations[0].status,
    ).toBe('pending');
  });
});
