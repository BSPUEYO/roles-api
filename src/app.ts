import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  isResponseSerializationError,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Db } from 'mongodb';
import { z } from 'zod';
import type { AppConfig } from './config.js';
import { PlacesRepository } from './places/repository.js';
import { placesRoutes } from './places/routes.js';
import { PlacesService } from './places/service.js';
import { systemClock, type Clock } from './shared/clock.js';
import { AppError, type ErrorBody } from './shared/errors.js';
import { WeatherCache } from './weather/cache.js';
import { OpenMeteoClient, type WeatherProvider } from './weather/open-meteo-client.js';
import { WeatherService } from './weather/service.js';

export interface AppDependencies {
  config: AppConfig;
  db: Db;
  clock?: Clock;
  weatherProvider?: WeatherProvider;
  logger?: FastifyServerOptions['logger'];
}

export const API_VERSION = '1.0.0';

function errorBody(code: string, message: string, details?: Record<string, unknown>): ErrorBody {
  return { error: { code, message, ...(details ? { details } : {}) } };
}

export async function buildApp(deps: AppDependencies): Promise<FastifyInstance> {
  const { config, db } = deps;
  const clock = deps.clock ?? systemClock;

  const app = Fastify({
    logger: deps.logger ?? { level: config.logLevel },
    // Untrusted input: keep payloads small (a place is well under 2 KB).
    bodyLimit: 16 * 1024,
    routerOptions: { ignoreTrailingSlash: true },
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await app.register(fastifySwagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Rolês API',
        version: API_VERSION,
        description:
          'Catálogo público de locais com pegada de natureza (Fase 1). ' +
          'Weather data by [Open-Meteo.com](https://open-meteo.com/) — CC BY 4.0.',
      },
      servers: [{ url: `http://localhost:${config.port}`, description: 'Local' }],
      tags: [
        { name: 'places', description: 'RN-01 a RN-06' },
        { name: 'weather', description: 'RN-07 (Open-Meteo)' },
        { name: 'health', description: 'Operational' },
      ],
    },
    transform: jsonSchemaTransform,
  });
  await app.register(fastifySwaggerUi, { routePrefix: '/docs' });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      if (error.headers) void reply.headers(error.headers);
      return reply.code(error.statusCode).send(errorBody(error.code, error.message, error.details));
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send(
        errorBody('VALIDATION_ERROR', 'request validation failed', {
          location: error.validationContext,
          issues: error.validation.map((issue) => ({
            path: issue.instancePath.split('/').filter(Boolean),
            message: issue.message,
          })),
        }),
      );
    }
    if (isResponseSerializationError(error)) {
      request.log.error({ err: error }, 'response serialization failed');
      return reply.code(500).send(errorBody('INTERNAL_ERROR', 'internal server error'));
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      // Fastify client errors: malformed JSON, unsupported media type, body too large, …
      const code = (error as { code?: string }).code ?? 'BAD_REQUEST';
      return reply.code(status).send(errorBody(code, (error as Error).message));
    }
    request.log.error({ err: error }, 'unhandled error');
    return reply.code(500).send(errorBody('INTERNAL_ERROR', 'internal server error'));
  });

  app.setNotFoundHandler((request, reply) =>
    reply
      .code(404)
      .send(errorBody('ROUTE_NOT_FOUND', `route ${request.method} ${request.url} not found`)),
  );

  const placesRepository = new PlacesRepository(db);
  const placesService = new PlacesService(placesRepository, {
    duplicateRadiusMeters: config.duplicateRadiusMeters,
    editLimitTimeZone: config.editLimitTimeZone,
    clock,
  });
  const weatherProvider =
    deps.weatherProvider ??
    new OpenMeteoClient({ baseUrl: config.openMeteoBaseUrl, timeoutMs: config.openMeteoTimeoutMs });
  const weatherCache = config.weatherCacheTtlSeconds > 0 ? new WeatherCache(db) : null;
  const weatherService = new WeatherService(placesService, weatherProvider, weatherCache, {
    cacheTtlSeconds: config.weatherCacheTtlSeconds,
    clock,
    logger: app.log,
  });

  app.withTypeProvider<ZodTypeProvider>().get(
    '/health',
    {
      schema: {
        tags: ['health'],
        summary: 'Liveness and database connectivity',
        response: {
          200: z.object({ status: z.literal('ok'), database: z.literal('up') }),
          503: z.object({ status: z.literal('degraded'), database: z.literal('down') }),
        },
      },
    },
    async (_request, reply) => {
      try {
        await db.command({ ping: 1 });
        return reply.code(200).send({ status: 'ok', database: 'up' });
      } catch {
        return reply.code(503).send({ status: 'degraded', database: 'down' });
      }
    },
  );

  await app.register(placesRoutes, { placesService, weatherService });

  return app;
}

/** Creates the indexes the business rules depend on (2dsphere for RN-01/RN-03, TTL for RN-07). */
export async function ensureIndexes(db: Db): Promise<void> {
  await new PlacesRepository(db).ensureIndexes();
  await new WeatherCache(db).ensureIndexes();
}
