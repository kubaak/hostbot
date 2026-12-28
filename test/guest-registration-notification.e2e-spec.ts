import { GUEST_DETAILS } from './guest-registration-fixtures';
import { useNotificationTestContext } from './guest-registration-notification-fixtures';

const HOST_EMAIL = 'notified-host@hostbot.test';
const PUBLIC_WEB_URL = 'http://localhost:5173';

/**
 * The guest registration notification: the email a host gets when a guest
 * makes a submission through the guest link. Sending is not
 * awaited by the guest's request, so tests wait for the email to appear.
 */
describe('Guest registration notification (e2e)', () => {
  const {
    emailSender,
    setUp,
    anotherGuest,
    guestSubmit,
    hostWrite,
    waitForEmails,
  } = useNotificationTestContext(HOST_EMAIL);

  it("emails the host once on a guest's first submission", async () => {
    const first = await setUp({ extraGuests: 3 });
    await guestSubmit(first);
    await waitForEmails(1);

    const fixture = await anotherGuest(first);
    await guestSubmit(fixture, { documentNumber: 'CD999' });

    const [, email] = await waitForEmails(2);
    const link = `${PUBLIC_WEB_URL}/app/bookings/${fixture.bookingId}`;

    expect(email.to).toBe(HOST_EMAIL);
    expect(email.subject).toBe(
      `Guest registered for Apartment, ${fixture.stay}`,
    );
    for (const body of [email.text, email.html]) {
      expect(body).toContain(
        'Guest 3 of 4 has submitted their registration (2 of 4 submitted in total)',
      );
      expect(body).toContain(link);
    }
  });

  it('puts none of the submitted guest details in the email', async () => {
    await guestSubmit(await setUp());

    const [email] = await waitForEmails(1);
    const content = [email.subject, email.text, email.html].join('\n');

    // Short codes such as purposeCode '10' could appear in dates or IDs by
    // chance, so check the values that identify the guest.
    for (const value of [
      GUEST_DETAILS.surname,
      GUEST_DETAILS.givenNames,
      GUEST_DETAILS.dateOfBirth,
      GUEST_DETAILS.documentNumber,
      GUEST_DETAILS.permanentHomeAddress,
    ]) {
      expect(content).not.toContain(value);
    }
  });

  it('sends no email for a host edit in the guest editor', async () => {
    const fixture = await setUp();

    await hostWrite(fixture);
    await hostWrite(fixture, { surname: 'Edited' });

    await waitForEmails(0);
  });

  it('responds to the guest without waiting for the email to be sent', async () => {
    const fixture = await setUp();
    emailSender.failure = 'hang';

    const response = await fixture.guestAgent
      .post('/api/public/guest/registrations')
      .send(GUEST_DETAILS)
      .timeout(2_000);

    expect(response.status).toBe(201);
    await waitForEmails(1);
  });
});
