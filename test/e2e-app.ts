import type { Server } from 'node:http';
import { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import { Connection } from 'mongoose';

import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/app.setup';
import { GoogleOAuthClient } from '../src/auth/google/google-oauth.client';
import { EmailSender } from '../src/notifications/email-sender';

export interface E2eAppOverrides {
  googleClient?: Pick<
    GoogleOAuthClient,
    'isConfigured' | 'buildAuthorizationUrl' | 'exchangeCode'
  >;
  emailSender?: EmailSender;
}

const TEST_DATABASE_NAME = 'hostbot-test';

export function getConnection(app: INestApplication): Connection {
  return app.get<Connection>(getConnectionToken());
}

function assertTestDatabase(connection: Connection): void {
  const databaseName = connection.db?.databaseName ?? connection.name;

  if (databaseName !== TEST_DATABASE_NAME) {
    throw new Error(
      `Unsafe E2E database connection. ` +
        `Expected "${TEST_DATABASE_NAME}", ` +
        `but connected to "${databaseName}".`,
    );
  }
}

/**
 * Boots the full AppModule the way main.ts does, and refuses to continue
 * unless it is connected to the dedicated test database.
 */
export async function createE2eApp(
  overrides: E2eAppOverrides = {},
): Promise<NestExpressApplication<Server>> {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error('E2E tests must run with NODE_ENV=test');
  }

  const builder = Test.createTestingModule({
    imports: [AppModule],
  });

  if (overrides.googleClient) {
    builder
      .overrideProvider(GoogleOAuthClient)
      .useValue(overrides.googleClient);
  }

  if (overrides.emailSender) {
    builder.overrideProvider(EmailSender).useValue(overrides.emailSender);
  }

  const moduleFixture: TestingModule = await builder.compile();

  const app =
    moduleFixture.createNestApplication<NestExpressApplication<Server>>();

  configureApplication(app);

  // Listen up front: given a server that isn't listening, supertest starts
  // it for each request and closes it when that request ends, which resets
  // the other requests of a concurrent test.
  await app.listen(0, '127.0.0.1');

  try {
    assertTestDatabase(getConnection(app));
  } catch (error) {
    await app.close();
    throw error;
  }

  return app;
}

export async function clearTestDatabase(app: INestApplication): Promise<void> {
  const connection = getConnection(app);

  assertTestDatabase(connection);

  await Promise.all([
    connection.collection('hosts').deleteMany({}),
    connection.collection('accommodations').deleteMany({}),
    connection.collection('bookings').deleteMany({}),
  ]);
}
