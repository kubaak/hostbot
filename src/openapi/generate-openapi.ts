/**
 * Writes the OpenAPI document to openapi.json without starting the server.
 * Run from dist/ (npm run openapi:generate): the Swagger CLI plugin that
 * infers DTO and response schemas only runs during nest build.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { API_PREFIX } from '../app.setup';
import { buildOpenApiDocument } from './openapi.config';

async function generate(): Promise<void> {
  // Preview mode resolves modules without instantiating providers, so no
  // database connection is opened.
  const app = await NestFactory.create(AppModule, {
    preview: true,
    logger: ['error'],
  });

  // configureApplication() needs ConfigService, which preview mode doesn't
  // instantiate; the route prefix is the only part the document depends on.
  app.setGlobalPrefix(API_PREFIX);

  const document = buildOpenApiDocument(app);
  const outputPath = resolve(process.argv[2] ?? 'openapi.json');

  writeFileSync(outputPath, `${JSON.stringify(sortKeys(document), null, 2)}\n`);
  await app.close();
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }

  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys((value as Record<string, unknown>)[key])]),
    );
  }

  return value;
}

void generate();
