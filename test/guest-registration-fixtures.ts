import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { addDays, format } from 'date-fns';
import { Types } from 'mongoose';
import request from 'supertest';

import type { BookingDocument } from '../src/bookings/schemas/booking.schema';
import type { GuestLinkTokenResponseDto } from '../src/bookings/dto/coordinator.dto';
import type { CreateBookingResponseDto } from '../src/bookings/dto/booking-response.dto';
import type { AccommodationResponseDto } from '../src/accommodations/dto/accommodation-response.dto';
import { getConnection } from './e2e-app';
import { toDocumentKey } from '../src/bookings/services/document-key';
import { CitizenshipCode } from '../src/bookings/schemas/citizenship-code.enum';
import { PurposeCode } from '../src/bookings/schemas/purpose-code.enum';

export const GUEST_DETAILS = {
  surname: 'Novak',
  givenNames: 'Jan',
  dateOfBirth: '1990-05-12',
  citizenshipCode: CitizenshipCode.CZE,
  purposeCode: PurposeCode.Tourism,
  documentNumber: 'AB123456',
  permanentHomeAddress: 'Prague, Czech Republic',
  hasPermanentResidenceInCzechRepublic: true,
};

export type TestAgent = ReturnType<typeof request.agent>;

export interface BookingWithGuestLink {
  hostAgent: TestAgent;
  bookingId: string;
  /** The booking's extra guest registrations, in order. */
  guestIds: string[];
  /** The lead guest's registration. */
  leadGuestId: string;
  rawGuestLinkToken: string;
  rawCoordinatorToken: string;
}

export async function findBooking(
  app: INestApplication<Server>,
  id: string,
): Promise<BookingDocument> {
  const booking = await getConnection(app)
    .collection<BookingDocument>('bookings')
    .findOne({ _id: new Types.ObjectId(id) });
  assert(booking);
  return booking;
}

export const LEAD_GUEST = { firstName: 'Lead', lastName: 'Guest' };

/**
 * Signs up a host, creates an accommodation and a booking with the lead
 * guest plus pending extra guest registrations (one by default), and issues
 * its guest link.
 */
export async function createBookingWithGuestLink(
  app: INestApplication<Server>,
  hostEmail: string,
  options: { extraGuests?: number } = {},
): Promise<BookingWithGuestLink> {
  const { extraGuests = 1 } = options;
  const hostAgent = request.agent(app.getHttpServer());
  const credentials = { email: hostEmail, password: 'SecurePassword123!' };

  expect(
    (
      await hostAgent
        .post('/api/auth/signup')
        .send({ ...credentials, displayName: 'Host' })
    ).status,
  ).toBe(201);
  expect(
    (await hostAgent.post('/api/auth/signin').send(credentials)).status,
  ).toBe(200);

  const accommodation = await hostAgent
    .post('/api/accommodations')
    .send({ name: 'Apartment', timeZone: 'Europe/Prague' });
  expect(accommodation.status).toBe(201);
  const accommodationId = (accommodation.body as AccommodationResponseDto).id;

  const now = new Date();
  const booking = await hostAgent
    .post(`/api/accommodations/${accommodationId}/bookings`)
    .send({
      leadGuest: LEAD_GUEST,
      checkIn: format(addDays(now, 30), 'yyyy-MM-dd'),
      checkOut: format(addDays(now, 35), 'yyyy-MM-dd'),
      guestCount: extraGuests + 1,
    });
  expect(booking.status).toBe(201);
  const { id: bookingId, coordinatorToken: rawCoordinatorToken } =
    booking.body as CreateBookingResponseDto;

  const stored = await findBooking(app, bookingId);
  const guestIds = stored.guestRegistrations.map((registration) =>
    registration._id.toString(),
  );

  return {
    hostAgent,
    bookingId,
    guestIds,
    leadGuestId: stored.leadGuest._id.toString(),
    rawGuestLinkToken: await issueGuestLink(hostAgent, bookingId),
    rawCoordinatorToken,
  };
}

/** Issues a new guest link for the booking, as its host. */
export async function issueGuestLink(
  hostAgent: TestAgent,
  bookingId: string,
): Promise<string> {
  const token = await hostAgent.post(`/api/bookings/${bookingId}/guest-link`);
  expect(token.status).toBe(200);

  return (token.body as GuestLinkTokenResponseDto).guestLinkToken;
}

/**
 * Opens the guest link on an agent: exchanges it for the guest link cookie.
 * A new agent, so a new browser, unless one is given.
 */
export async function openGuestLink(
  app: INestApplication<Server>,
  rawGuestLinkToken: string,
  guestAgent: TestAgent = request.agent(app.getHttpServer()),
): Promise<TestAgent> {
  expect(
    (
      await guestAgent
        .post('/api/public/sessions/guest')
        .set('Authorization', `Bearer ${rawGuestLinkToken}`)
    ).status,
  ).toBe(200);

  return guestAgent;
}

/** A guest's submission through the guest link; returns the response. */
export function addGuest(
  guestAgent: TestAgent,
  details: Record<string, unknown> = {},
) {
  return guestAgent
    .post('/api/public/guest/registrations')
    .send({ ...GUEST_DETAILS, ...details });
}

/**
 * The ID of the registration that holds the given details' document. A
 * guest's submission doesn't return it, so tests read it from the database.
 */
export async function findRegistrationIdByDocument(
  app: INestApplication<Server>,
  bookingId: string,
  details: Record<string, unknown> = {},
): Promise<string> {
  const { citizenshipCode, documentNumber } = {
    ...GUEST_DETAILS,
    ...details,
  };
  const documentKey = toDocumentKey(citizenshipCode, documentNumber);
  const registration = (
    await findBooking(app, bookingId)
  ).guestRegistrations.find(
    ({ details: stored }) => stored?.documentKey === documentKey,
  );
  assert(registration);

  return registration._id.toString();
}

/** Exchanges a coordinator token for a coordinator session on a new agent. */
export async function createCoordinatorSession(
  app: INestApplication<Server>,
  rawCoordinatorToken: string,
): Promise<TestAgent> {
  const coordinatorAgent = request.agent(app.getHttpServer());

  expect(
    (
      await coordinatorAgent
        .post('/api/public/sessions/coordinator')
        .set('Authorization', `Bearer ${rawCoordinatorToken}`)
    ).status,
  ).toBe(200);

  return coordinatorAgent;
}
