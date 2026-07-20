import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AUTH_COOKIE_NAME } from './auth/auth.constants';
import { ConfigKey } from './config/config-key.constants';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);

  const configService = app.get(ConfigService);

  app.enableShutdownHooks();
  app.use(helmet());
  app.use(cookieParser());

  configureApplication(app);

  //todo
  // Enable CORS for frontend
  // app.enableCors({
  //   origin: configService.getOrThrow<string>('FRONTEND_ORIGIN'),
  //   credentials: true,
  // });

  const swaggerConfig = new DocumentBuilder()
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

  const openApiDocument = SwaggerModule.createDocument(app, swaggerConfig);

  SwaggerModule.setup('api/docs', app, openApiDocument);

  const port = configService.get<number>(ConfigKey.Port, 3000);

  await app.listen(port);
}

export function configureApplication(app: INestApplication): void {
  app.setGlobalPrefix('api');
  app.use(cookieParser());

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
}

void bootstrap();
