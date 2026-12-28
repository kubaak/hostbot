import { getConnection } from './e2e-app';
import { GUEST_DETAILS } from './guest-registration-fixtures';
import { useNotificationTestContext } from './guest-registration-notification-fixtures';

const HOST_EMAIL = 'edge-case-host@hostbot.test';

/**
 * The guest registration notification when the host can't be emailed or
 * the email provider fails: the guest's write is never affected, and
 * failures are logged without personal data. Also running totals across
 * several guests on one booking.
 */
describe('Guest registration notification edge cases (e2e)', () => {
  const {
    app,
    emailSender,
    logger,
    setUp,
    anotherGuest,
    guestSubmit,
    waitForEmails,
  } = useNotificationTestContext(HOST_EMAIL);

  it('sends no email when the host is inactive, and the guest can still submit', async () => {
    const fixture = await setUp();
    await getConnection(app())
      .collection('hosts')
      .updateOne({ email: HOST_EMAIL }, { $set: { isActive: false } });

    await guestSubmit(fixture);

    await waitForEmails(0);
  });

  it('sends no email when the host no longer exists, and the guest can still submit', async () => {
    const fixture = await setUp();
    await getConnection(app())
      .collection('hosts')
      .deleteOne({ email: HOST_EMAIL });

    await guestSubmit(fixture);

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
          .post('/api/public/guest/registrations')
          .send(GUEST_DETAILS);

        expect(response.status).toBe(201);
        expect(response.body).toEqual({ bookingId: fixture.bookingId });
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

    await guestSubmit(fixture);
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
      fixture.rawGuestLinkToken,
      GUEST_DETAILS.surname,
      GUEST_DETAILS.givenNames,
      GUEST_DETAILS.documentNumber,
    ]) {
      expect(everythingLogged).not.toContain(secret);
    }
  });

  it('sends each of two guests on one booking their own email, with running totals', async () => {
    const first = await setUp({ extraGuests: 3 });
    const second = await anotherGuest(first);

    await Promise.all([
      guestSubmit(first),
      guestSubmit(second, { documentNumber: 'CD999' }),
    ]);

    const emails = await waitForEmails(2);
    const pattern =
      /Guest (\d) of 4 has submitted their registration \((\d) of 4 submitted in total\)/;
    const counts = emails.map(({ text }) => {
      const [, guest, total] = pattern.exec(text) ?? [];
      return { guest, total };
    });

    // The writes race, so either guest's email may come first, but each
    // counts the submissions made up to and including its own write.
    // The lead guest is guest 1, so the extra guests are 2 and 3.
    expect(counts.map(({ guest }) => guest).sort()).toEqual(['2', '3']);
    expect(counts.map(({ total }) => total).sort()).toEqual(['1', '2']);
  });
});
