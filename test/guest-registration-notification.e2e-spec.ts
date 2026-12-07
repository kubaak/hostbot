import { GUEST_DETAILS } from './guest-registration-fixtures';
import { useNotificationTestContext } from './guest-registration-notification-fixtures';

const HOST_EMAIL = 'notified-host@hostomat.test';
const PUBLIC_WEB_URL = 'http://localhost:5173';

/**
 * The guest registration notification: the email a host gets when a guest
 * makes a submission or correction through their guest link. Sending is not
 * awaited by the guest's request, so tests wait for the email to appear.
 */
describe('Guest registration notification (e2e)', () => {
  const { emailSender, setUp, guestWrite, hostWrite, waitForEmails } =
    useNotificationTestContext(HOST_EMAIL);

  it("emails the host once on a guest's first submission", async () => {
    const fixture = await setUp({ guestCount: 3, guestIndex: 1 });

    await guestWrite(fixture);

    const [email] = await waitForEmails(1);
    const link = `${PUBLIC_WEB_URL}/app/bookings/${fixture.bookingId}`;

    expect(email.to).toBe(HOST_EMAIL);
    expect(email.subject).toBe(
      `Guest registered for Apartment, ${fixture.stay}`,
    );
    for (const body of [email.text, email.html]) {
      expect(body).toContain(
        'Guest 2 of 3 has submitted their registration (1 of 3 submitted in total)',
      );
      expect(body).toContain(link);
    }
  });

  it('puts none of the submitted guest details in the email', async () => {
    await guestWrite(await setUp());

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

  it('emails the host once more, as a correction, when the guest corrects their details', async () => {
    const fixture = await setUp({ guestCount: 2 });

    await guestWrite(fixture);
    await waitForEmails(1);
    await guestWrite(fixture, { surname: 'Corrected' });

    const [, correction] = await waitForEmails(2);

    expect(correction.to).toBe(HOST_EMAIL);
    expect(correction.subject).toBe(
      `Guest registration corrected for Apartment, ${fixture.stay}`,
    );
    for (const body of [correction.text, correction.html]) {
      expect(body).toContain(
        'Guest 1 of 2 has corrected their registration (1 of 2 submitted in total)',
      );
    }
  });

  it('emails a correction when the guest writes a guest registration the host filled in', async () => {
    const fixture = await setUp();

    await hostWrite(fixture);
    await guestWrite(fixture, { surname: 'Guest' });

    const [email] = await waitForEmails(1);

    expect(email.subject).toBe(
      `Guest registration corrected for Apartment, ${fixture.stay}`,
    );
    expect(email.text).toContain(
      'Guest 1 of 1 has corrected their registration (1 of 1 submitted in total)',
    );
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
      .put('/api/public/guest-registration')
      .send({ ...GUEST_DETAILS, guestId: fixture.guestId })
      .timeout(2_000);

    expect(response.status).toBe(200);
    await waitForEmails(1);
  });
});
