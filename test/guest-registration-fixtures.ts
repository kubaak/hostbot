import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { addDays, format } from 'date-fns';
import { Types } from 'mongoose';
import request from 'supertest';

import type { BookingDocument } from '../src/bookings/schemas/booking.schema';
import type { RegenerateGuestTokenResponseDto } from '../src/bookings/dto/coordinator.dto';
import type { CreateBookingResponseDto } from '../src/bookings/dto/booking-response.dto';
import type { AccommodationResponseDto } from '../src/accommodations/dto/accommodation-response.dto';
import { getConnection } from './e2e-app';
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

export interface BookingWithGuestToken {
  hostAgent: TestAgent;
  bookingId: string;
  guestId: string;
  rawGuestToken: string;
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

/**
 * Signs up a host, creates an accommodation and a booking with pending
 * guest registrations (one by default), and issues the token of the guest
 * registration at `guestIndex`.
 */
export async function createBookingWithGuestToken(
  app: INestApplication<Server>,
  hostEmail: string,
  options: { guestCount?: number; guestIndex?: number } = {},
): Promise<BookingWithGuestToken> {
  const { guestCount = 1, guestIndex = 0 } = options;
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
      checkIn: format(addDays(now, 30), 'yyyy-MM-dd'),
      checkOut: format(addDays(now, 35), 'yyyy-MM-dd'),
      guestCount,
    });
  expect(booking.status).toBe(201);
  const { id: bookingId, coordinatorToken: rawCoordinatorToken } =
    booking.body as CreateBookingResponseDto;

  const guestId = (await findBooking(app, bookingId)).guestRegistrations[
    guestIndex
  ]._id.toString();

  return {
    hostAgent,
    bookingId,
    guestId,
    rawGuestToken: await issueGuestToken(hostAgent, bookingId, guestId),
    rawCoordinatorToken,
  };
}

/** Issues a new guest token for one guest registration, as its host. */
export async function issueGuestToken(
  hostAgent: TestAgent,
  bookingId: string,
  guestId: string,
): Promise<string> {
  const token = await hostAgent.post(
    `/api/bookings/${bookingId}/guests/${guestId}/token`,
  );
  expect(token.status).toBe(200);

  return (token.body as RegenerateGuestTokenResponseDto).guestToken;
}

/** Exchanges a guest token for a guest session cookie on a new agent. */
export async function createGuestSession(
  app: INestApplication<Server>,
  rawGuestToken: string,
): Promise<TestAgent> {
  const guestAgent = request.agent(app.getHttpServer());

  expect(
    (
      await guestAgent
        .post('/api/public/sessions/guest')
        .set('Authorization', `Bearer ${rawGuestToken}`)
    ).status,
  ).toBe(200);

  return guestAgent;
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
