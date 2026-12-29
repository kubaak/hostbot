import type { Server } from 'node:http';
import { INestApplication, type LoggerService } from '@nestjs/common';

import type {
  EmailMessage,
  EmailSender,
} from '../src/notifications/email-sender';
import { clearTestDatabase, createE2eApp } from './e2e-app';
import type { GuestRegistrationResponseDto } from '../src/bookings/dto/guest-response.dto';
import {
  addGuest,
  type BookingWithGuestLink,
  createBookingWithGuestLink,
  findBooking,
  findRegistrationIdByDocument,
  GUEST_DETAILS,
  openGuestLink,
  type TestAgent,
} from './guest-registration-fixtures';

/** How long to wait for an email that should not be sent. */
const SETTLE_MS = 200;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * A provider error whose message echoes the email it failed to send, as a
 * real provider's might, so tests can show the message is never logged.
 */
export class SendFailedError extends Error {
  override name = 'SendFailedError';

  constructor(message: EmailMessage) {
    super(`Could not send to ${message.to}: ${message.subject}`);
  }
}

/** Records everything the app logs, at every level. */
export class RecordingLogger implements LoggerService {
  readonly entries: { level: string; message: string }[] = [];

  log(message: unknown, ...rest: unknown[]): void {
    this.record('log', message, rest);
  }
  error(message: unknown, ...rest: unknown[]): void {
    this.record('error', message, rest);
  }
  warn(message: unknown, ...rest: unknown[]): void {
    this.record('warn', message, rest);
  }
  debug(message: unknown, ...rest: unknown[]): void {
    this.record('debug', message, rest);
  }
  verbose(message: unknown, ...rest: unknown[]): void {
    this.record('verbose', message, rest);
  }

  private record(level: string, message: unknown, rest: unknown[]): void {
    this.entries.push({
      level,
      message: [message, ...rest].map((part) => String(part)).join(' '),
    });
  }
}

/** Records every email instead of sending it. */
export class RecordingEmailSender implements EmailSender {
  readonly sent: EmailMessage[] = [];
  /**
   * After recording the email: 'hang' never settles, 'throw' throws
   * synchronously, 'reject' returns a rejected promise.
   */
  failure: 'hang' | 'throw' | 'reject' | null = null;

  send(message: EmailMessage): Promise<void> {
    this.sent.push(message);

    switch (this.failure) {
      case 'hang':
        return new Promise<void>(() => {});
      case 'throw':
        throw new SendFailedError(message);
      case 'reject':
        return Promise.reject(new SendFailedError(message));
      default:
        return Promise.resolve();
    }
  }
}

export interface NotificationFixture extends BookingWithGuestLink {
  /** One guest's browser, with the guest link opened. */
  guestAgent: TestAgent;
  /** The registration this guest's submission added, or the host's. */
  submittedGuestId?: string;
  stay: string;
}

export interface NotificationTestContext {
  app: () => INestApplication<Server>;
  emailSender: RecordingEmailSender;
  logger: RecordingLogger;
  /** Creates the host's booking and opens its guest link in one browser. */
  setUp: (options?: { extraGuests?: number }) => Promise<NotificationFixture>;
  /** Another guest's browser on the same booking, with the guest link opened. */
  anotherGuest: (fixture: NotificationFixture) => Promise<NotificationFixture>;
  /** The guest's submission through the guest link; expects a 201. */
  guestSubmit: (
    fixture: NotificationFixture,
    details?: Record<string, unknown>,
  ) => Promise<void>;
  /**
   * The host's write in the guest editor: a correction of the guest's
   * registration (200), or else a new registration (201), whose ID becomes
   * `submittedGuestId`.
   */
  hostWrite: (
    fixture: NotificationFixture,
    details?: Record<string, unknown>,
  ) => Promise<void>;
  /**
   * Waits for `count` emails, then gives a stray extra send time to land, so
   * the length check means exactly `count`.
   */
  waitForEmails: (count: number) => Promise<EmailMessage[]>;
}

/**
 * Registers the Jest hooks for a guest registration notification suite: one
 * app with a recording email sender and logger, reset before each test.
 * Each suite boots its own app, so signup rate limits don't carry over.
 */
export function useNotificationTestContext(
  hostEmail: string,
): NotificationTestContext {
  let app: INestApplication<Server> | undefined;
  const emailSender = new RecordingEmailSender();
  const logger = new RecordingLogger();
  const getApp = (): INestApplication<Server> => {
    if (!app) throw new Error('The notification suite has not started');
    return app;
  };

  beforeAll(async () => {
    app = await createE2eApp({ emailSender });
    app.useLogger(logger);
  });

  beforeEach(async () => {
    await clearTestDatabase(getApp());
    emailSender.sent.length = 0;
    emailSender.failure = null;
    logger.entries.length = 0;
  });

  afterAll(async () => {
    await clearTestDatabase(getApp());
    await getApp().close();
  });

  return {
    app: getApp,
    emailSender,
    logger,

    async setUp(options = {}) {
      const booking = await createBookingWithGuestLink(
        getApp(),
        hostEmail,
        options,
      );
      const guestAgent = await openGuestLink(
        getApp(),
        booking.rawGuestLinkToken,
      );
      const { checkIn, checkOut } = await findBooking(
        getApp(),
        booking.bookingId,
      );

      return { ...booking, guestAgent, stay: `${checkIn}–${checkOut}` };
    },

    async anotherGuest(fixture) {
      return {
        ...fixture,
        guestAgent: await openGuestLink(getApp(), fixture.rawGuestLinkToken),
        submittedGuestId: undefined,
      };
    },

    async guestSubmit(fixture, details = {}) {
      const response = await addGuest(fixture.guestAgent, details);

      expect(response.status).toBe(201);
      fixture.submittedGuestId = await findRegistrationIdByDocument(
        getApp(),
        fixture.bookingId,
        details,
      );
    },

    async hostWrite(fixture, details = {}) {
      const guestsPath = `/api/bookings/${fixture.bookingId}/guests`;
      const body = { ...GUEST_DETAILS, ...details };

      if (fixture.submittedGuestId !== undefined) {
        const response = await fixture.hostAgent
          .put(`${guestsPath}/${fixture.submittedGuestId}`)
          .send(body);

        expect(response.status).toBe(200);
        return;
      }

      const response = await fixture.hostAgent.post(guestsPath).send(body);

      expect(response.status).toBe(201);
      fixture.submittedGuestId = (
        response.body as GuestRegistrationResponseDto
      ).id;
    },

    async waitForEmails(count) {
      const deadline = Date.now() + 2_000;

      while (emailSender.sent.length < count && Date.now() < deadline) {
        await sleep(10);
      }
      await sleep(SETTLE_MS);

      expect(emailSender.sent).toHaveLength(count);
      return emailSender.sent;
    },
  };
}
