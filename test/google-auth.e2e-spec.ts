import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

import {
  AUTH_COOKIE_NAME,
  GOOGLE_STATE_COOKIE_NAME,
} from '../src/auth/auth.constants';
import type { GoogleIdentity } from '../src/auth/google/google-oauth.client';
import { clearTestDatabase, createE2eApp, getConnection } from './e2e-app';

const FAILURE = '/signin?error=google';

function setCookies(res: request.Response): string[] {
  const header = res.headers['set-cookie'] as string[] | string | undefined;
  return header === undefined ? [] : Array.isArray(header) ? header : [header];
}

function cookieValue(res: request.Response, name: string): string | undefined {
  const line = setCookies(res).find((c) => c.startsWith(`${name}=`));
  return line?.slice(name.length + 1).split(';')[0];
}

function decodeJwt(token: string): Record<string, string> {
  return JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  ) as Record<string, string>;
}

describe('Google sign-in (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let server: Server;
  let identity: Partial<GoogleIdentity> & { exchangeError?: boolean };

  const fakeClient = {
    isConfigured: () => true,
    buildAuthorizationUrl: () => 'https://accounts.google.com/fake',
    exchangeCode: (): Promise<GoogleIdentity> => {
      if (identity.exchangeError) return Promise.reject(new Error('bad code'));
      return Promise.resolve({
        sub: 'google-sub-1',
        email: 'google-host@hostomat.test',
        emailVerified: true,
        name: 'Google Host',
        ...identity,
      });
    },
  };

  const hosts = () => getConnection(app).collection('hosts');

  /** Starts the flow and returns the state cookie plus its decoded claims. */
  async function startFlow(returnTo?: string) {
    const res = await request(server)
      .get('/api/auth/google')
      .query(returnTo ? { returnTo } : {})
      .expect(302);
    const cookie = cookieValue(res, GOOGLE_STATE_COOKIE_NAME) as string;
    return { cookie, claims: decodeJwt(cookie) };
  }

  function callback(cookie: string, state: string): request.Test {
    return request(server)
      .get('/api/auth/google/callback')
      .query({ code: 'auth-code', state })
      .set('Cookie', `${GOOGLE_STATE_COOKIE_NAME}=${cookie}`);
  }

  beforeEach(async () => {
    identity = {};
    app = await createE2eApp({ googleClient: fakeClient });
    server = app.getHttpServer();
    await clearTestDatabase(app);
  });

  afterEach(async () => {
    await app.close();
  });

  it('redirects to Google with PKCE, state and nonce and sets the state cookie', async () => {
    // Use the real client (configured through the e2e env) for the URL.
    await app.close();
    app = await createE2eApp();
    server = app.getHttpServer();

    const res = await request(server)
      .get('/api/auth/google')
      .query({ returnTo: '/app/bookings?x=1' })
      .expect(302);

    const location = new URL(res.headers.location);
    expect(location.origin + location.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    );
    const claims = decodeJwt(
      cookieValue(res, GOOGLE_STATE_COOKIE_NAME) as string,
    );
    expect(location.searchParams.get('code_challenge_method')).toBe('S256');
    expect(location.searchParams.get('code_challenge')).toBeTruthy();
    expect(location.searchParams.get('state')).toBe(claims.state);
    expect(location.searchParams.get('nonce')).toBe(claims.nonce);
    expect(location.searchParams.get('scope')).toBe('openid email profile');
    expect(location.searchParams.get('prompt')).toBe('select_account');
    expect(location.searchParams.get('redirect_uri')).toBe(
      'http://localhost:5173/api/auth/google/callback',
    );
    expect(claims.returnTo).toBe('/app/bookings?x=1');

    const cookieLine = setCookies(res).find((c) =>
      c.startsWith(`${GOOGLE_STATE_COOKIE_NAME}=`),
    ) as string;
    expect(cookieLine).toContain('HttpOnly');
    expect(cookieLine).toContain('Path=/api/auth/google');
    expect(cookieLine).toContain('SameSite=Lax');
    expect(cookieLine).toContain('Max-Age=600');
  });

  it('replaces an unsafe returnTo with /app', async () => {
    const { claims } = await startFlow('//evil.com');

    expect(claims.returnTo).toBe('/app');
  });

  it('fails the callback without a state cookie', async () => {
    const res = await request(server)
      .get('/api/auth/google/callback')
      .query({ code: 'c', state: 's' })
      .expect(302);

    expect(res.headers.location).toBe(FAILURE);
    expect(setCookies(res).join(';')).not.toContain(AUTH_COOKIE_NAME);
  });

  it('fails the callback on state mismatch and clears the state cookie', async () => {
    const { cookie } = await startFlow();

    const res = await callback(cookie, 'wrong-state').expect(302);

    expect(res.headers.location).toBe(FAILURE);
    expect(cookieValue(res, GOOGLE_STATE_COOKIE_NAME)).toBe('');
    expect(await hosts().countDocuments()).toBe(0);
  });

  it('fails the callback when Google reports an error', async () => {
    const res = await request(server)
      .get('/api/auth/google/callback')
      .query({ error: 'access_denied' })
      .expect(302);

    expect(res.headers.location).toBe(FAILURE);
  });

  it('creates a Google-only host, sets the session and hands off to the SPA', async () => {
    const { cookie, claims } = await startFlow('/app/bookings?x=1');
    identity = { nonce: claims.nonce };

    const res = await callback(cookie, claims.state).expect(302);

    expect(res.headers.location).toBe(
      `/signin/google/complete?returnTo=${encodeURIComponent('/app/bookings?x=1')}`,
    );
    const session = cookieValue(res, AUTH_COOKIE_NAME);
    expect(session).toBeTruthy();

    const me = await request(server)
      .get('/api/auth/me')
      .set('Cookie', `${AUTH_COOKIE_NAME}=${session}`)
      .expect(200);
    expect(me.body).toMatchObject({
      email: 'google-host@hostomat.test',
      displayName: 'Google Host',
    });

    const stored = await hosts().findOne({
      email: 'google-host@hostomat.test',
    });
    expect(stored?.googleSub).toBe('google-sub-1');
    expect(stored?.passwordHash).toBeUndefined();
  });

  it('refuses password signin for a Google-only host', async () => {
    const { cookie, claims } = await startFlow();
    identity = { nonce: claims.nonce };
    await callback(cookie, claims.state).expect(302);

    await request(server)
      .post('/api/auth/signin')
      .send({ email: 'google-host@hostomat.test', password: 'Whatever123!' })
      .expect(401);
  });

  async function signupPasswordHost(email: string) {
    await request(server)
      .post('/api/auth/signup')
      .send({
        email,
        password: 'SecurePassword123!',
        displayName: 'Password Host',
      })
      .expect(201);
  }

  it('links an existing gmail.com password host and removes its password', async () => {
    await signupPasswordHost('someone@gmail.com');

    const { cookie, claims } = await startFlow();
    identity = { nonce: claims.nonce, email: 'someone@gmail.com' };
    const res = await callback(cookie, claims.state).expect(302);

    expect(res.headers.location).toContain('/signin/google/complete');
    expect(await hosts().countDocuments()).toBe(1);
    const stored = await hosts().findOne({ email: 'someone@gmail.com' });
    expect(stored?.googleSub).toBe('google-sub-1');
    expect(stored?.passwordHash).toBeUndefined();

    await request(server)
      .post('/api/auth/signin')
      .send({ email: 'someone@gmail.com', password: 'SecurePassword123!' })
      .expect(401);
  });

  it('invalidates a session issued before the Google link but not the new one', async () => {
    await signupPasswordHost('someone@gmail.com');
    const signin = await request(server)
      .post('/api/auth/signin')
      .send({ email: 'someone@gmail.com', password: 'SecurePassword123!' })
      .expect(200);
    const oldSession = cookieValue(signin, AUTH_COOKIE_NAME) as string;
    await request(server)
      .get('/api/auth/me')
      .set('Cookie', `${AUTH_COOKIE_NAME}=${oldSession}`)
      .expect(200);

    const { cookie, claims } = await startFlow();
    identity = { nonce: claims.nonce, email: 'someone@gmail.com' };
    const res = await callback(cookie, claims.state).expect(302);
    const newSession = cookieValue(res, AUTH_COOKIE_NAME) as string;

    await request(server)
      .get('/api/auth/me')
      .set('Cookie', `${AUTH_COOKIE_NAME}=${oldSession}`)
      .expect(401);
    await request(server)
      .get('/api/auth/me')
      .set('Cookie', `${AUTH_COOKIE_NAME}=${newSession}`)
      .expect(200);
  });

  it('links an existing host when the hd claim matches the email domain', async () => {
    await signupPasswordHost('boss@corp.example');

    const { cookie, claims } = await startFlow();
    identity = {
      nonce: claims.nonce,
      email: 'boss@corp.example',
      hd: 'corp.example',
    };
    const res = await callback(cookie, claims.state).expect(302);

    expect(res.headers.location).toContain('/signin/google/complete');
    const stored = await hosts().findOne({ email: 'boss@corp.example' });
    expect(stored?.googleSub).toBe('google-sub-1');
  });

  it('refuses a non-authoritative email for an existing host and leaves it untouched', async () => {
    await signupPasswordHost('victim@corp.example');

    const { cookie, claims } = await startFlow();
    identity = { nonce: claims.nonce, email: 'victim@corp.example' };
    const res = await callback(cookie, claims.state).expect(302);

    expect(res.headers.location).toBe(FAILURE);
    expect(cookieValue(res, AUTH_COOKIE_NAME)).toBeUndefined();
    const stored = await hosts().findOne({ email: 'victim@corp.example' });
    expect(stored?.googleSub).toBeUndefined();
    expect(stored?.passwordHash).toBeDefined();

    await request(server)
      .post('/api/auth/signin')
      .send({ email: 'victim@corp.example', password: 'SecurePassword123!' })
      .expect(200);
  });

  it('still creates a new host for a non-authoritative email', async () => {
    const { cookie, claims } = await startFlow();
    identity = { nonce: claims.nonce, email: 'new@corp.example' };

    const res = await callback(cookie, claims.state).expect(302);

    expect(res.headers.location).toContain('/signin/google/complete');
    expect(await hosts().countDocuments({ email: 'new@corp.example' })).toBe(1);
  });

  it('redirects to the failure page when the token exchange fails', async () => {
    const { cookie, claims } = await startFlow();
    identity = { nonce: claims.nonce, exchangeError: true };

    const res = await callback(cookie, claims.state).expect(302);

    expect(res.headers.location).toBe(FAILURE);
    expect(cookieValue(res, AUTH_COOKIE_NAME)).toBeUndefined();
  });

  it('redirects to the failure page, not a 500, on an unexpected error', async () => {
    const { cookie, claims } = await startFlow();
    identity = { nonce: claims.nonce, email: `${'a'.repeat(330)}@gmail.com` };

    const res = await callback(cookie, claims.state).expect(302);

    expect(res.headers.location).toBe(FAILURE);
    expect(cookieValue(res, AUTH_COOKIE_NAME)).toBeUndefined();
    expect(await hosts().countDocuments()).toBe(0);
  });

  it('does not accept the state cookie as a session', async () => {
    const { cookie } = await startFlow();

    await request(server)
      .get('/api/auth/me')
      .set('Cookie', `${AUTH_COOKIE_NAME}=${cookie}`)
      .expect(401);
  });

  it('redirects a throttled callback to the failure page', async () => {
    let last: request.Response | undefined;
    for (let i = 0; i < 11; i++) {
      last = await request(server)
        .get('/api/auth/google/callback')
        .query({ error: 'access_denied' });
    }

    expect(last?.status).toBe(302);
    expect(last?.headers.location).toBe(FAILURE);
  });

  it('redirects a throttled start to the failure page', async () => {
    let last: request.Response | undefined;
    for (let i = 0; i < 11; i++) {
      last = await request(server).get('/api/auth/google');
    }

    expect(last?.status).toBe(302);
    expect(last?.headers.location).toBe(FAILURE);
  });

  it('redirects the start to the failure page when Google is not configured', async () => {
    await app.close();
    app = await createE2eApp({
      googleClient: { ...fakeClient, isConfigured: () => false },
    });
    server = app.getHttpServer();

    const res = await request(server).get('/api/auth/google').expect(302);

    expect(res.headers.location).toBe(FAILURE);
    expect(cookieValue(res, GOOGLE_STATE_COOKIE_NAME)).toBeUndefined();
  });

  it('refuses an unverified email and a mismatched nonce', async () => {
    const first = await startFlow();
    identity = { nonce: first.claims.nonce, emailVerified: false };
    const unverified = await callback(first.cookie, first.claims.state);
    expect(unverified.headers.location).toBe(FAILURE);

    const second = await startFlow();
    identity = { nonce: 'not-the-nonce' };
    const badNonce = await callback(second.cookie, second.claims.state);
    expect(badNonce.headers.location).toBe(FAILURE);

    expect(await hosts().countDocuments()).toBe(0);
  });

  it('refuses an inactive host', async () => {
    await hosts().insertOne({
      email: 'google-host@hostomat.test',
      isActive: false,
      googleSub: 'google-sub-1',
    });
    const { cookie, claims } = await startFlow();
    identity = { nonce: claims.nonce };

    const res = await callback(cookie, claims.state);

    expect(res.headers.location).toBe(FAILURE);
    expect(cookieValue(res, AUTH_COOKIE_NAME)).toBeUndefined();
  });
});
