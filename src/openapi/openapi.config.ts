import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';
import { AUTH_COOKIE_NAME } from '../auth/auth.constants';

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Hostomat API')
    .setDescription(
      'Guest registration, UNL export, and accommodation city-tax API',
    )
    .setVersion('1.0')
    .addCookieAuth(AUTH_COOKIE_NAME)
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
      },
      'public-access',
    )
    .build();

  return SwaggerModule.createDocument(app, config);
}
