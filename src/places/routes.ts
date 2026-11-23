import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { placeWeatherSchema } from '../weather/schemas.js';
import type { WeatherService } from '../weather/service.js';
import {
  createPlaceBodySchema,
  errorSchema,
  listPlacesQuerySchema,
  placeIdParamsSchema,
  placeListSchema,
  placeSchema,
  updatePlaceBodySchema,
} from './schemas.js';
import type { PlacesService } from './service.js';

export interface PlacesRoutesOptions {
  placesService: PlacesService;
  weatherService: WeatherService;
}

const tags = ['places'];

export const placesRoutes: FastifyPluginAsync<PlacesRoutesOptions> = async (app, opts) => {
  const { placesService, weatherService } = opts;
  const r = app.withTypeProvider<ZodTypeProvider>();

  // RN-01 — Cadastro
  r.post(
    '/places',
    {
      schema: {
        tags,
        summary: 'Create a place (RN-01, RN-03)',
        description:
          'Creates a place. The environment must be compatible with the category. ' +
          'Rejected with 409 DUPLICATE_PLACE if a place of the same category with a similar name ' +
          'exists within DUPLICATE_RADIUS_METERS (default 100 m).',
        body: createPlaceBodySchema,
        response: { 201: placeSchema, 400: errorSchema, 409: errorSchema },
      },
    },
    async (request, reply) => {
      const place = await placesService.create(request.body);
      return reply.code(201).header('location', `/places/${place.id}`).send(place);
    },
  );

  // RN-02 — Leitura pública
  r.get(
    '/places',
    {
      schema: {
        tags,
        summary: 'List places (RN-02)',
        description: 'Public, paginated listing ordered by creation date (newest first).',
        querystring: listPlacesQuerySchema,
        response: { 200: placeListSchema, 400: errorSchema },
      },
    },
    async (request) => placesService.list(request.query),
  );

  r.get(
    '/places/:id',
    {
      schema: {
        tags,
        summary: 'Get a place (RN-02)',
        params: placeIdParamsSchema,
        response: { 200: placeSchema, 400: errorSchema, 404: errorSchema },
      },
    },
    async (request) => placesService.getById(request.params.id),
  );

  // RN-04 / RN-05 — Edição com limite diário
  r.patch(
    '/places/:id',
    {
      schema: {
        tags,
        summary: 'Edit a place (RN-04, RN-05)',
        description:
          'Partial update of name, category, environment, location and/or description. ' +
          'The id is immutable. Each place can be edited at most once per calendar day in ' +
          'EDIT_LIMIT_TIMEZONE (default America/Sao_Paulo); further edits return 409 EDIT_LIMIT_REACHED.',
        params: placeIdParamsSchema,
        body: updatePlaceBodySchema,
        response: { 200: placeSchema, 400: errorSchema, 404: errorSchema, 409: errorSchema },
      },
    },
    async (request) => placesService.update(request.params.id, request.body),
  );

  // RN-06 — Exclusão (hard delete)
  r.delete(
    '/places/:id',
    {
      schema: {
        tags,
        summary: 'Delete a place (RN-06)',
        description: 'Physical (hard) delete.',
        params: placeIdParamsSchema,
        response: {
          204: z.null().meta({ description: 'Deleted' }),
          400: errorSchema,
          404: errorSchema,
        },
      },
    },
    async (request, reply) => {
      await placesService.delete(request.params.id);
      return reply.code(204).send(null);
    },
  );

  // RN-07 — Previsão
  r.get(
    '/places/:id/weather',
    {
      schema: {
        tags: ['weather'],
        summary: 'Weather forecast for a place (RN-07)',
        description:
          'On-demand Open-Meteo Forecast for the place coordinate: precipitation, temperature, ' +
          'sunrise and sunset (7 days). Weather data by Open-Meteo.com (CC BY 4.0). ' +
          'Provider 429 → 503 WEATHER_PROVIDER_RATE_LIMITED (with Retry-After); provider 5xx → 502 ' +
          'WEATHER_PROVIDER_UNAVAILABLE; timeout → 504. Results are cached for ' +
          'WEATHER_CACHE_TTL_SECONDS per coordinate rounded to 2 decimals.',
        params: placeIdParamsSchema,
        response: {
          200: placeWeatherSchema,
          400: errorSchema,
          404: errorSchema,
          502: errorSchema,
          503: errorSchema,
          504: errorSchema,
        },
      },
    },
    async (request) => weatherService.getForPlace(request.params.id),
  );
};
