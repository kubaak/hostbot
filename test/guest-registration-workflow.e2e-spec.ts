import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { addDays, format } from 'date-fns';
import { Types } from 'mongoose';
import request from 'supertest';

import { AUTH_COOKIE_NAME } from '../src/auth/auth.constants';
import { PublicAccessCookie } from '../src/bookings/public-access/public-access-cookie.enum';
import {
  BookingDocument,
  BookingStatus,
  GuestRegistrationStatus,
} from '../src/bookings/schemas/booking.schema';
import {
  CoordinatorBookingResponseDto,
  GuestLinkTokenResponseDto,
} from '../src/bookings/dto/coordinator.dto';
import { GuestBookingContextResponseDto } from '../src/bookings/dto/guest-response.dto';
import {
  BookingResponseDto,
  CreateBookingResponseDto,
} from '../src/bookings/dto/booking-response.dto';
import { HostResponseDto } from '../src/hosts/dto/host-response.dto';
import { SignInResponseDto } from '../src/auth/dto/signin-response.dto';
import { getAccessExpiration } from '../src/common/utilities/date.utils';
import { hashToken } from '../src/common/utilities/token.utils';
import { AccommodationResponseDto } from '../src/accommodations/dto/accommodation-response.dto';
import { Accommodation } from '../src/accommodations/schemas/accommodation.schema';
import { HostDocument } from '../src/hosts/schemas/host.schema';
import { clearTestDatabase, createE2eApp, getConnection } from './e2e-app';
import { CitizenshipCode } from '../src/bookings/schemas/citizenship-code.enum';
import { PurposeCode } from '../src/bookings/schemas/purpose-code.enum';

const TEST_HOST_EMAIL = 'e2e-host@hostbot.test';
const TEST_HOST_PASSWORD = 'SecurePassword123!';
const TEST_HOST_DISPLAY_NAME = 'E2E Host';

const TEST_ACCOMMODATION_NAME = 'Hostbot E2E Apartment';

const TEST_ACCOMMODATION_TIME_ZONE = 'Europe/Prague';

const STORED_GUEST_DETAILS = {
  surname: 'Novak',
  givenNames: 'Jan',
  dateOfBirth: '1990-05-12',
  citizenshipCode: CitizenshipCode.CZE,
  documentNumber: 'AB123456',
  permanentHomeAddress: 'Prague, Czech Republic',
  hasPermanentResidenceInCzechRepublic: true,
};

// A Czech permanent resident, so the purpose code is sent but not stored.
const TEST_GUEST_DETAILS = {
  ...STORED_GUEST_DETAILS,
  purposeCode: PurposeCode.Tourism,
};

type TestAgent = ReturnType<typeof request.agent>;

async function findHostByEmail(
  app: INestApplication,
  email: string,
): Promise<HostDocument | null> {
  return getConnection(app).collection<HostDocument>('hosts').findOne({
    email: email.toLowerCase(),
  });
}

async function findAccommodationById(
  app: INestApplication,
  id: string,
): Promise<Accommodation | null> {
  return getConnection(app)
    .collection<Accommodation>('accommodations')
    .findOne({
      _id: new Types.ObjectId(id),
    });
}

async function findBookingById(
  app: INestApplication,
  id: string,
): Promise<BookingDocument | null> {
  return getConnection(app)
    .collection<BookingDocument>('bookings')
    .findOne({
      _id: new Types.ObjectId(id),
    });
}

async function expectDocumentCounts(
  app: INestApplication,
  expected: {
    hosts: number;
    accommodations: number;
    bookings: number;
  },
): Promise<void> {
  const connection = getConnection(app);

  const [hostCount, accommodationCount, bookingCount] = await Promise.all([
    connection.collection('hosts').countDocuments(),
    connection.collection('accommodations').countDocuments(),
    connection.collection('bookings').countDocuments(),
  ]);

  expect(hostCount).toBe(expected.hosts);
  expect(accommodationCount).toBe(expected.accommodations);
  expect(bookingCount).toBe(expected.bookings);
}

function getSetCookieHeaders(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string');
  }

  if (typeof value === 'string') {
    return [value];
  }

  return [];
}

function findCookieHeader(headers: string[], cookieName: string): string {
  const cookie = headers.find((value) => value.startsWith(`${cookieName}=`));

  assert(cookie, `Expected Set-Cookie header for ${cookieName}`);

  return cookie;
}

function expectCookieAttributes(
  cookie: string,
  options: {
    sameSite: 'Lax';
    secure: boolean;
  },
): void {
  expect(cookie.toLowerCase()).toContain('httponly');

  expect(cookie.toLowerCase()).toContain(
    `samesite=${options.sameSite.toLowerCase()}`,
  );

  if (options.secure) {
    expect(cookie.toLowerCase()).toContain('secure');
  } else {
    expect(cookie.toLowerCase()).not.toContain('secure');
  }
}

function expectCookieCleared(headers: string[], cookieName: string): void {
  const cookie = findCookieHeader(headers, cookieName);

  const hasMaxAgeZero = /max-age=0/i.test(cookie);

  const expiresMatch = /expires=([^;]+)/i.exec(cookie);

  const hasPastExpiration =
    expiresMatch !== null && new Date(expiresMatch[1]).getTime() <= Date.now();

  expect(hasMaxAgeZero || hasPastExpiration).toBe(true);
}

function expectRawTokenNotPersisted(
  booking: BookingDocument,
  rawToken: string,
): void {
  expect(JSON.stringify(booking)).not.toContain(rawToken);
}

describe('Hostbot guest registration workflow (e2e)', () => {
  let app: INestApplication<Server>;
  let hostAgent: TestAgent;
  let coordinatorAgent: TestAgent;
  let guestAgent: TestAgent;

  beforeAll(async () => {
    app = await createE2eApp();

    const server = app.getHttpServer();

    hostAgent = request.agent(server);
    coordinatorAgent = request.agent(server);
    guestAgent = request.agent(server);
  });

  beforeEach(async () => {
    await clearTestDatabase(app);
  });

  afterAll(async () => {
    await clearTestDatabase(app);
    await app.close();
  });

  it('completes the host, coordinator, and guest workflow', async () => {
    // 1. Sign up host

    const signupResponse = await hostAgent.post('/api/auth/signup').send({
      email: TEST_HOST_EMAIL,
      password: TEST_HOST_PASSWORD,
      displayName: TEST_HOST_DISPLAY_NAME,
    });

    expect(signupResponse.status).toBe(201);

    const signupBody = signupResponse.body as HostResponseDto;

    expect(signupBody.email).toBe(TEST_HOST_EMAIL.toLowerCase());

    expect(signupBody.displayName).toBe(TEST_HOST_DISPLAY_NAME);

    expect(signupBody.isActive).toBe(true);

    expect(signupBody).not.toHaveProperty('passwordHash');

    await expectDocumentCounts(app, {
      hosts: 1,
      accommodations: 0,
      bookings: 0,
    });

    const persistedHost = await findHostByEmail(app, TEST_HOST_EMAIL);

    assert(persistedHost);

    expect(persistedHost._id.toString()).toBe(signupBody.id);

    expect(persistedHost.passwordHash).toBeDefined();

    expect(persistedHost.passwordHash).not.toBe(TEST_HOST_PASSWORD);

    expect(persistedHost.isActive).toBe(true);

    // 2. Sign in host

    const signinResponse = await hostAgent.post('/api/auth/signin').send({
      email: TEST_HOST_EMAIL,
      password: TEST_HOST_PASSWORD,
    });

    expect(signinResponse.status).toBe(200);

    const signinBody = signinResponse.body as SignInResponseDto;

    expect(signinBody.host.id).toBe(signupBody.id);

    expect(signinBody.host).not.toHaveProperty('passwordHash');

    const hostCookie = findCookieHeader(
      getSetCookieHeaders(signinResponse.headers['set-cookie']),
      AUTH_COOKIE_NAME,
    );

    expectCookieAttributes(hostCookie, {
      sameSite: 'Lax',
      secure: false,
    });

    const hostAfterSignin = await findHostByEmail(app, TEST_HOST_EMAIL);

    assert(hostAfterSignin);

    expect(hostAfterSignin.passwordHash).toBe(persistedHost.passwordHash);

    // 3. Create accommodation

    const createAccommodationResponse = await hostAgent
      .post('/api/accommodations')
      .send({
        name: TEST_ACCOMMODATION_NAME,
        timeZone: TEST_ACCOMMODATION_TIME_ZONE,
      });

    expect(createAccommodationResponse.status).toBe(201);

    const accommodationBody =
      createAccommodationResponse.body as AccommodationResponseDto;

    expect(accommodationBody.name).toBe(TEST_ACCOMMODATION_NAME);

    expect(accommodationBody.timeZone).toBe(TEST_ACCOMMODATION_TIME_ZONE);

    expect(accommodationBody.isActive).toBe(true);

    const accommodationId = accommodationBody.id;

    await expectDocumentCounts(app, {
      hosts: 1,
      accommodations: 1,
      bookings: 0,
    });

    const persistedAccommodation = await findAccommodationById(
      app,
      accommodationId,
    );

    assert(persistedAccommodation);

    expect(persistedAccommodation.hostId.toString()).toBe(signupBody.id);

    expect(persistedAccommodation.isActive).toBe(true);

    // 4. Create booking

    const now = new Date();

    const checkIn = format(addDays(now, 30), 'yyyy-MM-dd');

    const checkOut = format(addDays(now, 35), 'yyyy-MM-dd');

    const createBookingResponse = await hostAgent
      .post(`/api/accommodations/${accommodationId}/bookings`)
      .send({
        leadGuest: { firstName: '  John Michael ', lastName: ' Smith  ' },
        checkIn,
        checkOut,
        // The lead guest plus one extra guest, who registers through the link.
        guestCount: 2,
        externalReference: 'E2E-BOOKING-001',
      });

    expect(createBookingResponse.status).toBe(201);

    const bookingBody = createBookingResponse.body as CreateBookingResponseDto;

    expect(bookingBody.coordinatorToken).toBeTruthy();

    expect(bookingBody.leadGuest).toMatchObject({
      firstName: 'John Michael',
      lastName: 'Smith',
      status: GuestRegistrationStatus.Pending,
    });

    expect(bookingBody.accommodationId).toBe(accommodationId);

    expect(bookingBody.accommodationName).toBe(TEST_ACCOMMODATION_NAME);

    expect(bookingBody.status).toBe(BookingStatus.Open);

    expect(bookingBody.guestCount).toBe(2);

    const bookingId = bookingBody.id;

    const rawCoordinatorToken = bookingBody.coordinatorToken;

    await expectDocumentCounts(app, {
      hosts: 1,
      accommodations: 1,
      bookings: 1,
    });

    const persistedBooking = await findBookingById(app, bookingId);

    assert(persistedBooking);

    expect(persistedBooking.hostId.toString()).toBe(signupBody.id);

    expect(persistedBooking.accommodationId.toString()).toBe(accommodationId);

    expect(persistedBooking.accommodationName).toBe(TEST_ACCOMMODATION_NAME);

    expect(persistedBooking.accommodationTimeZone).toBe(
      TEST_ACCOMMODATION_TIME_ZONE,
    );

    expect(persistedBooking.checkIn).toBe(checkIn);

    expect(persistedBooking.checkOut).toBe(checkOut);

    expect(persistedBooking.leadGuest).toMatchObject({
      firstName: 'John Michael',
      lastName: 'Smith',
      status: GuestRegistrationStatus.Pending,
    });

    expect(persistedBooking.leadGuest.details).toBeUndefined();

    expect(persistedBooking.guestRegistrations).toHaveLength(1);

    const originalGuestSlot = persistedBooking.guestRegistrations[0];

    expect(originalGuestSlot._id).toBeDefined();

    expect(originalGuestSlot.status).toBe(GuestRegistrationStatus.Pending);

    expect(persistedBooking.guestLinkAccess).toBeUndefined();

    expect(originalGuestSlot.details).toBeUndefined();

    expect(persistedBooking.coordinatorAccess.tokenHash).toBe(
      hashToken(rawCoordinatorToken),
    );

    expect(persistedBooking.coordinatorAccess.expiresAt.getTime()).toBe(
      getAccessExpiration(checkIn, TEST_ACCOMMODATION_TIME_ZONE).getTime(),
    );

    expectRawTokenNotPersisted(persistedBooking, rawCoordinatorToken);

    const guestRegistrationId = originalGuestSlot._id.toString();

    // 5. Sign out host

    const signoutResponse = await hostAgent.post('/api/auth/signout');

    expect(signoutResponse.status).toBe(204);

    expectCookieCleared(
      getSetCookieHeaders(signoutResponse.headers['set-cookie']),
      AUTH_COOKIE_NAME,
    );

    expect((await hostAgent.get('/api/auth/me')).status).toBe(401);

    // 6. Create coordinator session

    const createCoordinatorSessionResponse = await coordinatorAgent
      .post('/api/public/sessions/coordinator')
      .set('Authorization', `Bearer ${rawCoordinatorToken}`);

    expect(createCoordinatorSessionResponse.status).toBe(200);
    expect(createCoordinatorSessionResponse.body).toEqual({ bookingId });

    const coordinatorCookie = findCookieHeader(
      getSetCookieHeaders(
        createCoordinatorSessionResponse.headers['set-cookie'],
      ),
      PublicAccessCookie.Coordinator,
    );

    expectCookieAttributes(coordinatorCookie, {
      sameSite: 'Lax',
      secure: false,
    });

    const bookingAfterCoordinatorSession = await findBookingById(
      app,
      bookingId,
    );

    assert(bookingAfterCoordinatorSession);

    expect(bookingAfterCoordinatorSession.__v).toBe(persistedBooking.__v);

    expect(bookingAfterCoordinatorSession.coordinatorAccess.tokenHash).toBe(
      hashToken(rawCoordinatorToken),
    );

    const coordinatorBookingResponse = await coordinatorAgent.get(
      '/api/public/coordinator/booking',
    );

    expect(coordinatorBookingResponse.status).toBe(200);

    const coordinatorBookingBody =
      coordinatorBookingResponse.body as CoordinatorBookingResponseDto;

    expect(coordinatorBookingBody.bookingId).toBe(bookingId);
    expect(coordinatorBookingBody.guestRegistrations).toHaveLength(1);

    expect(coordinatorBookingBody.guestRegistrations[0]).not.toHaveProperty(
      'details',
    );

    // 7. Generate the guest link

    const versionBeforeGuestLink = bookingAfterCoordinatorSession.__v;

    const generateGuestLinkResponse = await coordinatorAgent.post(
      '/api/public/coordinator/guest-link',
    );

    expect(generateGuestLinkResponse.status).toBe(200);

    const rawGuestLinkToken = (
      generateGuestLinkResponse.body as GuestLinkTokenResponseDto
    ).guestLinkToken;

    expect(rawGuestLinkToken).toBeTruthy();

    const bookingAfterGuestLink = await findBookingById(app, bookingId);

    assert(bookingAfterGuestLink?.guestLinkAccess);

    expect(bookingAfterGuestLink.__v).toBeGreaterThan(versionBeforeGuestLink);

    expect(bookingAfterGuestLink.guestLinkAccess.tokenHash).toBe(
      hashToken(rawGuestLinkToken),
    );

    expect(bookingAfterGuestLink.guestLinkAccess.expiresAt.getTime()).toBe(
      bookingAfterGuestLink.coordinatorAccess.expiresAt.getTime(),
    );

    expect(bookingAfterGuestLink.guestRegistrations[0].status).toBe(
      GuestRegistrationStatus.Pending,
    );

    expectRawTokenNotPersisted(bookingAfterGuestLink, rawGuestLinkToken);

    // 8. End coordinator session

    const endCoordinatorSessionResponse = await coordinatorAgent.delete(
      '/api/public/sessions/coordinator',
    );

    expect(endCoordinatorSessionResponse.status).toBe(204);

    expectCookieCleared(
      getSetCookieHeaders(endCoordinatorSessionResponse.headers['set-cookie']),
      PublicAccessCookie.Coordinator,
    );

    expect(
      (await coordinatorAgent.get('/api/public/coordinator/booking')).status,
    ).toBe(401);

    const bookingAfterCoordinatorLogout = await findBookingById(app, bookingId);

    assert(bookingAfterCoordinatorLogout);

    expect(
      bookingAfterCoordinatorLogout.coordinatorAccess.revokedAt,
    ).toBeUndefined();

    // 9. Open the guest link

    const createGuestSessionResponse = await guestAgent
      .post('/api/public/sessions/guest')
      .set('Authorization', `Bearer ${rawGuestLinkToken}`);

    expect(createGuestSessionResponse.status).toBe(200);
    expect(createGuestSessionResponse.body).toEqual({ bookingId });

    const guestCookies = getSetCookieHeaders(
      createGuestSessionResponse.headers['set-cookie'],
    );

    expectCookieAttributes(
      findCookieHeader(guestCookies, PublicAccessCookie.GuestLink),
      { sameSite: 'Lax', secure: false },
    );

    // The guest link sets no other cookie: no per-browser guest state.
    expect(guestCookies).toHaveLength(1);

    const guestReadResponse = await guestAgent.get('/api/public/guest/booking');

    expect(guestReadResponse.status).toBe(200);

    expect(guestReadResponse.body).toEqual({
      bookingId,
      accommodationName: TEST_ACCOMMODATION_NAME,
      checkIn,
      checkOut,
      newGuests: 'available',
    });

    // 10. The guest submits: the pending registration is filled, write-once

    const bookingBeforeSubmission = await findBookingById(app, bookingId);

    assert(bookingBeforeSubmission);

    const invalidSubmission = await guestAgent
      .post('/api/public/guest/registrations')
      .send({ ...TEST_GUEST_DETAILS, guestId: guestRegistrationId });
    expect(invalidSubmission.status).toBe(400);

    const bookingAfterRejectedSubmission = await findBookingById(
      app,
      bookingId,
    );
    expect(bookingAfterRejectedSubmission?.__v).toBe(
      bookingBeforeSubmission.__v,
    );

    const submitResponse = await guestAgent
      .post('/api/public/guest/registrations')
      .send(TEST_GUEST_DETAILS);

    expect(submitResponse.status).toBe(201);

    // Nothing the guest submitted comes back, not even the registration ID.
    expect(submitResponse.body).toEqual({ bookingId });

    const finalBooking = await findBookingById(app, bookingId);

    assert(finalBooking);

    expect(finalBooking.__v).toBeGreaterThan(bookingBeforeSubmission.__v);

    expect(finalBooking.guestRegistrations).toHaveLength(1);

    const finalSlot = finalBooking.guestRegistrations[0];

    expect(finalSlot._id.toString()).toBe(guestRegistrationId);

    expect(finalSlot.status).toBe(GuestRegistrationStatus.Submitted);

    expect(finalSlot.details).toMatchObject(STORED_GUEST_DETAILS);

    expect(finalSlot.details?.documentKey).toBe('CZE:AB123456');

    expect(finalSlot.details).not.toHaveProperty('purposeCode');

    expect(finalSlot.author).toBe('guest');

    expect(finalSlot.submittedAt).toBeInstanceOf(Date);

    expect(finalSlot.updatedAt).toBeInstanceOf(Date);

    expect(finalBooking.status).toBe(BookingStatus.Open);

    expect(finalBooking.guestCount).toBe(2);

    expectRawTokenNotPersisted(finalBooking, rawCoordinatorToken);

    expectRawTokenNotPersisted(finalBooking, rawGuestLinkToken);

    const finalGuestReadResponse = await guestAgent.get(
      '/api/public/guest/booking',
    );

    expect(finalGuestReadResponse.status).toBe(200);

    const finalReadBody =
      finalGuestReadResponse.body as GuestBookingContextResponseDto;

    expect(finalReadBody.newGuests).toBe('full');

    expect(JSON.stringify(finalReadBody)).not.toContain(
      TEST_GUEST_DETAILS.documentNumber,
    );

    // A retry of the same submission adds no second guest.
    const retriedSubmission = await guestAgent
      .post('/api/public/guest/registrations')
      .send(TEST_GUEST_DETAILS);

    expect(retriedSubmission.status).toBe(409);

    const fullBooking = await guestAgent
      .post('/api/public/guest/registrations')
      .send({ ...TEST_GUEST_DETAILS, documentNumber: 'XY987654' });

    expect(fullBooking.status).toBe(409);
    expect(fullBooking.body).toMatchObject({ code: 'BOOKING_FULL' });

    // 11. Host lists bookings: summary only, no credentials or guest data

    const resigninResponse = await hostAgent.post('/api/auth/signin').send({
      email: TEST_HOST_EMAIL,
      password: TEST_HOST_PASSWORD,
    });

    expect(resigninResponse.status).toBe(200);

    const listResponse = await hostAgent.get('/api/bookings');

    expect(listResponse.status).toBe(200);

    const listBody = listResponse.body as BookingResponseDto[];

    expect(listBody).toHaveLength(1);

    expect(listBody[0]).toMatchObject({
      id: bookingId,
      accommodationId,
      accommodationName: TEST_ACCOMMODATION_NAME,
      externalReference: 'E2E-BOOKING-001',
      leadGuest: { firstName: 'John Michael', lastName: 'Smith' },
      checkIn,
      checkOut,
      status: BookingStatus.Open,
      guestCount: 2,
    });

    expect(listBody[0]).not.toHaveProperty('coordinatorAccess');

    expect(listBody[0]).not.toHaveProperty('guestRegistrations');

    expect(JSON.stringify(listBody)).not.toContain(
      TEST_GUEST_DETAILS.documentNumber,
    );

    // 12. Stale host drafts get a 409 instead of overwriting newer details

    const guestPath = `/api/bookings/${bookingId}/guests/${guestRegistrationId}`;

    const staleHostSave = await hostAgent
      .put(guestPath)
      .send({ ...TEST_GUEST_DETAILS, expectedUpdatedAt: null });

    expect(staleHostSave.status).toBe(409);

    const hostSave = await hostAgent.put(guestPath).send({
      ...TEST_GUEST_DETAILS,
      surname: 'Host-Corrected',
      expectedUpdatedAt: finalSlot.updatedAt?.toISOString(),
    });

    expect(hostSave.status).toBe(200);

    const afterHostSave = await findBookingById(app, bookingId);

    expect(afterHostSave?.guestRegistrations[0].details?.surname).toBe(
      'Host-Corrected',
    );

    // The guest link has no route to correct a registration.
    expect(
      (
        await guestAgent
          .put(`/api/public/guest/registrations/${guestRegistrationId}`)
          .send(TEST_GUEST_DETAILS)
      ).status,
    ).toBe(404);

    // 13. Releasing the registration lets the guest submit again

    const releaseResponse = await hostAgent.delete(`${guestPath}/registration`);

    expect(releaseResponse.status).toBe(200);
    expect(releaseResponse.body).toMatchObject({
      id: guestRegistrationId,
      status: GuestRegistrationStatus.Pending,
    });

    expect(
      (
        (await guestAgent.get('/api/public/guest/booking'))
          .body as GuestBookingContextResponseDto
      ).newGuests,
    ).toBe('available');

    expect(
      (
        await guestAgent
          .post('/api/public/guest/registrations')
          .send(TEST_GUEST_DETAILS)
      ).status,
    ).toBe(201);

    // 14. Ending the guest's visit clears the guest link cookie

    const endGuestSession = await guestAgent.delete(
      '/api/public/sessions/guest',
    );

    expect(endGuestSession.status).toBe(204);

    expectCookieCleared(
      getSetCookieHeaders(endGuestSession.headers['set-cookie']),
      PublicAccessCookie.GuestLink,
    );

    expect((await guestAgent.get('/api/public/guest/booking')).status).toBe(
      401,
    );
  });
});
