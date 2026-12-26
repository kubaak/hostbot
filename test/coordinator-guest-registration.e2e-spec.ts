import type { GuestRegistrationResponseDto } from '../src/bookings/dto/guest-response.dto';
import type { PublicGuestRegistrationResponseDto } from '../src/bookings/dto/guest-response.dto';
import type {
  CoordinatorBookingResponseDto,
  RegenerateGuestTokenResponseDto,
} from '../src/bookings/dto/coordinator.dto';
import {
  createCoordinatorSession,
  createGuestSession,
  findBooking,
  GUEST_DETAILS,
  type TestAgent,
} from './guest-registration-fixtures';
import {
  type NotificationFixture,
  useNotificationTestContext,
} from './guest-registration-notification-fixtures';

const HOST_EMAIL = 'coordinator-fills-host@hostbot.test';

interface CoordinatorFixture extends NotificationFixture {
  coordinatorAgent: TestAgent;
}

/**
 * Coordinators fill in guest registrations for guests who can't, but never
 * see guest-written details: not on their own routes, and not through a
 * guest link they issued (ADR 0001).
 */
describe('Coordinator guest registration (e2e)', () => {
  const context = useNotificationTestContext(HOST_EMAIL);
  const { guestWrite, hostWrite, waitForEmails } = context;

  async function setUp(): Promise<CoordinatorFixture> {
    const fixture = await context.setUp();
    const coordinatorAgent = await createCoordinatorSession(
      context.app(),
      fixture.rawCoordinatorToken,
    );

    return { ...fixture, coordinatorAgent };
  }

  function registrationPath(fixture: CoordinatorFixture): string {
    return `/api/public/coordinator/guests/${fixture.guestId}/registration`;
  }

  async function coordinatorSlot(fixture: CoordinatorFixture) {
    const response = await fixture.coordinatorAgent.get(
      '/api/public/coordinator/booking',
    );
    expect(response.status).toBe(200);

    const slot = (
      response.body as CoordinatorBookingResponseDto
    ).guestRegistrations.find(({ id }) => id === fixture.guestId);
    expect(slot).toBeDefined();
    return slot!;
  }

  async function coordinatorIssuedGuestSession(
    fixture: CoordinatorFixture,
  ): Promise<TestAgent> {
    const token = await fixture.coordinatorAgent.post(
      `/api/public/coordinator/guests/${fixture.guestId}/token`,
    );
    expect(token.status).toBe(200);

    return createGuestSession(
      context.app(),
      (token.body as RegenerateGuestTokenResponseDto).guestToken,
    );
  }

  it('fills in a pending registration as a submission, and notifies the host', async () => {
    const fixture = await setUp();

    const write = await fixture.coordinatorAgent
      .put(registrationPath(fixture))
      .send({ ...GUEST_DETAILS, expectedUpdatedAt: null });

    expect(write.status).toBe(200);
    const body = write.body as GuestRegistrationResponseDto;
    expect(body.status).toBe('submitted');
    expect(body.author).toBe('coordinator');
    expect(body.details?.surname).toBe(GUEST_DETAILS.surname);

    const read = await fixture.coordinatorAgent.get(registrationPath(fixture));
    expect(read.status).toBe(200);
    expect(
      (read.body as GuestRegistrationResponseDto).details?.documentNumber,
    ).toBe(GUEST_DETAILS.documentNumber);

    const [email] = await waitForEmails(1);
    expect(email.text).toContain(
      'The coordinator has submitted the registration of guest 1 of 1',
    );
  });

  it('never shows guest-written details to the coordinator, and replaces them only with the flag', async () => {
    const fixture = await setUp();
    await guestWrite(fixture, { surname: 'GuestOwn' });

    const slot = await coordinatorSlot(fixture);
    expect(slot.author).toBe('guest');
    expect(JSON.stringify(slot)).not.toContain('GuestOwn');

    const read = await fixture.coordinatorAgent.get(registrationPath(fixture));
    expect(read.status).toBe(404);
    expect(JSON.stringify(read.body)).not.toContain('GuestOwn');

    const withoutFlag = await fixture.coordinatorAgent
      .put(registrationPath(fixture))
      .send({ ...GUEST_DETAILS, surname: 'Replaced' });
    expect(withoutFlag.status).toBe(409);
    expect(JSON.stringify(withoutFlag.body)).not.toContain('GuestOwn');

    const replaced = await fixture.coordinatorAgent
      .put(registrationPath(fixture))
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

    // The host-issued guest link still works and now shows the replacement.
    const guestRead = await fixture.guestAgent.get(
      '/api/public/guest-registration',
    );
    expect(guestRead.status).toBe(200);
    expect(
      (guestRead.body as PublicGuestRegistrationResponseDto).details?.surname,
    ).toBe('Replaced');
  });

  it('rejects a replacement based on an older version of the guest details', async () => {
    const fixture = await setUp();
    await guestWrite(fixture);
    const { updatedAt } = await coordinatorSlot(fixture);
    await guestWrite(fixture, { surname: 'Newer' });

    const replaced = await fixture.coordinatorAgent
      .put(registrationPath(fixture))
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

  it("hides the registration again once the guest corrects the coordinator's details", async () => {
    const fixture = await setUp();
    await fixture.coordinatorAgent
      .put(registrationPath(fixture))
      .send(GUEST_DETAILS)
      .expect(200);

    await guestWrite(fixture, { surname: 'GuestFix' });

    expect((await coordinatorSlot(fixture)).author).toBe('guest');
    expect(
      (await fixture.coordinatorAgent.get(registrationPath(fixture))).status,
    ).toBe(404);
  });

  it("keeps a guest's registration guest-written after a host correction", async () => {
    const fixture = await setUp();
    await guestWrite(fixture);
    await hostWrite(fixture, { surname: 'HostFix' });

    expect((await coordinatorSlot(fixture)).author).toBe('guest');
    expect(
      (await fixture.coordinatorAgent.get(registrationPath(fixture))).status,
    ).toBe(404);
  });

  it('shows details the host filled in to the coordinator', async () => {
    const fixture = await setUp();
    await hostWrite(fixture, { surname: 'HostFilled' });

    const read = await fixture.coordinatorAgent.get(registrationPath(fixture));

    expect(read.status).toBe(200);
    const body = read.body as GuestRegistrationResponseDto;
    expect(body.author).toBe('host');
    expect(body.details?.surname).toBe('HostFilled');
  });

  it('never shows guest-written details through a guest link the coordinator issued', async () => {
    const fixture = await setUp();
    const guestAgent = await coordinatorIssuedGuestSession(fixture);

    const write = await guestAgent
      .put('/api/public/guest-registration')
      .send({ ...GUEST_DETAILS, guestId: fixture.guestId, surname: 'Secret' });
    expect(write.status).toBe(200);
    expect(JSON.stringify(write.body)).not.toContain('Secret');
    expect((write.body as GuestRegistrationResponseDto).detailsHidden).toBe(
      true,
    );

    const read = await guestAgent.get('/api/public/guest-registration');
    expect(read.status).toBe(200);
    const body = read.body as PublicGuestRegistrationResponseDto;
    expect(body.detailsHidden).toBe(true);
    expect(body.details).toBeUndefined();
    expect(body.updatedAt).toBeDefined();

    // The host still sees everything.
    const hostRead = await fixture.hostAgent.get(
      `/api/bookings/${fixture.bookingId}/guests/${fixture.guestId}`,
    );
    expect(
      (hostRead.body as GuestRegistrationResponseDto).details?.surname,
    ).toBe('Secret');
  });

  it('opens an empty form through a new coordinator-issued link for a registration the guest filled in', async () => {
    const fixture = await setUp();
    await guestWrite(fixture, { surname: 'Original' });

    const guestAgent = await coordinatorIssuedGuestSession(fixture);
    const read = await guestAgent.get('/api/public/guest-registration');

    expect(read.status).toBe(200);
    expect(JSON.stringify(read.body)).not.toContain('Original');
    expect(
      (read.body as PublicGuestRegistrationResponseDto).detailsHidden,
    ).toBe(true);
    // Issuing the link discards nothing.
    expect(
      (await findBooking(context.app(), fixture.bookingId))
        .guestRegistrations[0].details?.surname,
    ).toBe('Original');
  });

  it('hides guest-written details through a host-issued link too', async () => {
    const fixture = await setUp();
    await guestWrite(fixture, { surname: 'Mine' });

    const read = await fixture.guestAgent.get('/api/public/guest-registration');
    const body = read.body as PublicGuestRegistrationResponseDto;

    expect(read.status).toBe(200);
    expect(JSON.stringify(read.body)).not.toContain('Mine');
    expect(body.detailsHidden).toBe(true);
    expect(body.details).toBeUndefined();

    const hostRead = await fixture.hostAgent.get(
      `/api/bookings/${fixture.bookingId}/guests/${fixture.guestId}`,
    );
    expect(
      (hostRead.body as GuestRegistrationResponseDto).details?.surname,
    ).toBe('Mine');
  });

  it('is the uniform 404 after the host revokes coordinator access', async () => {
    const fixture = await setUp();
    await fixture.hostAgent
      .delete(`/api/bookings/${fixture.bookingId}/coordinator-access`)
      .expect(200);

    const write = await fixture.coordinatorAgent
      .put(registrationPath(fixture))
      .send(GUEST_DETAILS);

    expect(write.status).toBe(404);
    expect(
      (await findBooking(context.app(), fixture.bookingId))
        .guestRegistrations[0].status,
    ).toBe('pending');
  });
});
