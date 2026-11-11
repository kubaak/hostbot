import type { Server } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

import {
  AUTH_RATE_LIMIT,
  DEFAULT_RATE_LIMIT,
} from '../src/common/throttling/rate-limit.constants';
import { createE2eApp } from './e2e-app';

type TestRequest = (server: Server) => request.Test;

/**
 * Sends `count` requests one after another, expecting each to return `status`.
 * Sequential so the hit count at the limit is deterministic.
 */
async function expectRepeated(
  server: Server,
  sendRequest: TestRequest,
  count: number,
  status: number,
): Promise<void> {
  for (let i = 0; i < count; i++) {
    await sendRequest(server).expect(status);
  }
}

describe('Rate limiting (e2e)', () => {
  let app: NestExpressApplication<Server>;
  let server: Server;

  // A fresh app per test gives each test an empty in-memory throttler store,
  // so the budget one test uses up can't leak into the next.
  beforeEach(async () => {
    app = await createE2eApp();
    server = app.getHttpServer();
  });

  afterEach(async () => {
    await app.close();
  });

  it('blocks repeated signin attempts after the auth limit', async () => {
    const signin: TestRequest = (target) =>
      request(target).post('/api/auth/signin').send({
        email: 'rate-limit@hostomat.test',
        password: 'WrongPassword123!',
      });

    await expectRepeated(server, signin, AUTH_RATE_LIMIT.default.limit, 401);

    await signin(server).expect(429);
  });

  it('blocks repeated public session exchanges after the default limit', async () => {
    const exchange: TestRequest = (target) =>
      request(target).post('/api/public/sessions/guest');

    await expectRepeated(server, exchange, DEFAULT_RATE_LIMIT.limit, 401);

    await exchange(server).expect(429);
  });

  it('blocks repeated public booking reads after the default limit', async () => {
    const read: TestRequest = (target) =>
      request(target).get('/api/public/coordinator/booking');

    await expectRepeated(server, read, DEFAULT_RATE_LIMIT.limit, 401);

    await read(server).expect(429);
  });

  it('does not rate limit clearing a public session', async () => {
    const clear: TestRequest = (target) =>
      request(target).delete('/api/public/sessions/guest');

    await expectRepeated(server, clear, DEFAULT_RATE_LIMIT.limit + 1, 204);
  });
});
