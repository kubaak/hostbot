import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { configureApplication } from './app.setup';
import { ConfigKey } from './config/config-key.constants';
import { buildOpenApiDocument } from './openapi/openapi.config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  const configService = app.get(ConfigService);

  app.enableShutdownHooks();
  app.use(helmet());

  configureApplication(app);

  //todo
  // Enable CORS for frontend
  // app.enableCors({
  //   origin: configService.getOrThrow<string>('FRONTEND_ORIGIN'),
  //   credentials: true,
  // });

  const openApiDocument = buildOpenApiDocument(app);

  SwaggerModule.setup('api/docs', app, openApiDocument);

  const port = configService.get<number>(ConfigKey.Port, 3000);

  await app.listen(port);
}

void bootstrap();
