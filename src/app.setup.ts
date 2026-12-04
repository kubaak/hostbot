import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { ConfigKey } from './config/config-key.constants';

export const API_PREFIX = 'api';

/**
 * Request-handling setup shared by the running server and e2e tests.
 * Importing this file has no side effects, unlike main.ts.
 */
export function configureApplication(app: NestExpressApplication): void {
  const trustProxyHops = app
    .get(ConfigService)
    .get<number>(ConfigKey.TrustProxyHops);

  if (trustProxyHops !== undefined) {
    app.set('trust proxy', trustProxyHops);
  }

  app.setGlobalPrefix(API_PREFIX);
  app.use(cookieParser());

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
}
