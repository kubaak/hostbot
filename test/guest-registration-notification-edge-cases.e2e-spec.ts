import { getConnection } from './e2e-app';
import {
  createGuestSession,
  findBooking,
  GUEST_DETAILS,
  issueGuestToken,
} from './guest-registration-fixtures';
import {
  type NotificationFixture,
  useNotificationTestContext,
} from './guest-registration-notification-fixtures';

const HOST_EMAIL = 'edge-case-host@hostomat.test';

/**
 * The guest registration notification when the host can't be emailed or
 * the email provider fails: the guest's write is never affected, and
 * failures are logged without personal data. Also running totals across
 * several guests on one booking.
 */
describe('Guest registration notification edge cases (e2e)', () => {
  const { app, emailSender, logger, setUp, guestWrite, waitForEmails } =
    useNotificationTestContext(HOST_EMAIL);

  it('sends no email when the host is inactive, and the guest can still submit and correct', async () => {
    const fixture = await setUp();
    await getConnection(app())
      .collection('hosts')
      .updateOne({ email: HOST_EMAIL }, { $set: { isActive: false } });

    await guestWrite(fixture);
    await guestWrite(fixture, { surname: 'Corrected' });

    await waitForEmails(0);
  });

  it('sends no email when the host no longer exists, and the guest can still submit and correct', async () => {
    const fixture = await setUp();
    await getConnection(app())
      .collection('hosts')
      .deleteOne({ email: HOST_EMAIL });

    await guestWrite(fixture);
    await guestWrite(fixture, { surname: 'Corrected' });

    await waitForEmails(0);
  });

  it.each(['throw', 'reject'] as const)(
    "does not change the guest's response when sending fails (%s)",
    async (failure) => {
      const unhandledRejections: unknown[] = [];
      const onUnhandledRejection = (reason: unknown): void => {
        unhandledRejections.push(reason);
      };
      process.on('unhandledRejection', onUnhandledRejection);

      try {
        const fixture = await setUp();
        emailSender.failure = failure;

        const response = await fixture.guestAgent
          .put('/api/public/guest-registration')
          .send({ ...GUEST_DETAILS, guestId: fixture.guestId });

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({
          id: fixture.guestId,
          status: 'submitted',
          details: { surname: GUEST_DETAILS.surname },
        });
        await waitForEmails(1);
        expect(unhandledRejections).toEqual([]);
      } finally {
        process.off('unhandledRejection', onUnhandledRejection);
      }
    },
  );

  it('logs a failed send with a reason code, the booking and the error name only', async () => {
    const fixture = await setUp();
    emailSender.failure = 'reject';

    await guestWrite(fixture);
    await waitForEmails(1);

    const errors = logger.entries.filter(({ level }) => level === 'error');

    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain(
      'guest_registration_notification_failed',
    );
    expect(errors[0].message).toContain(`bookingId=${fixture.bookingId}`);
    expect(errors[0].message).toContain('error=SendFailedError');

    const everythingLogged = logger.entries
      .map(({ message }) => message)
      .join('\n');

    for (const secret of [
      HOST_EMAIL,
      fixture.rawGuestToken,
      GUEST_DETAILS.surname,
      GUEST_DETAILS.givenNames,
      GUEST_DETAILS.documentNumber,
    ]) {
      expect(everythingLogged).not.toContain(secret);
    }
  });

  it('sends each of two guests on one booking their own email, with running totals', async () => {
    const first = await setUp({ guestCount: 3 });
    const secondGuestId = (
      await findBooking(app(), first.bookingId)
    ).guestRegistrations[1]._id.toString();
    const second: NotificationFixture = {
      ...first,
      guestId: secondGuestId,
      guestAgent: await createGuestSession(
        app(),
        await issueGuestToken(first.hostAgent, first.bookingId, secondGuestId),
      ),
    };

    await Promise.all([guestWrite(first), guestWrite(second)]);

    const emails = await waitForEmails(2);
    const pattern =
      /Guest (\d) of 3 has submitted their registration \((\d) of 3 submitted in total\)/;
    const counts = emails.map(({ text }) => {
      const [, guest, total] = pattern.exec(text) ?? [];
      return { guest, total };
    });

    // The writes race, so either guest's email may come first, but each
    // counts the submissions made up to and including its own write.
    expect(counts.map(({ guest }) => guest).sort()).toEqual(['1', '2']);
    expect(counts.map(({ total }) => total).sort()).toEqual(['1', '2']);
  });
});
