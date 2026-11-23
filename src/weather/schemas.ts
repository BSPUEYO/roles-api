import { z } from 'zod';

const n = z.number().nullable();

export const placeWeatherSchema = z.object({
  placeId: z.string(),
  placeName: z.string(),
  location: z.object({ lat: z.number(), lon: z.number() }),
  forecast: z.object({
    latitude: z
      .number()
      .meta({ description: 'Latitude of the Open-Meteo grid cell used for the forecast' }),
    longitude: z
      .number()
      .meta({ description: 'Longitude of the Open-Meteo grid cell used for the forecast' }),
    timezone: z.string().meta({ description: 'Local IANA time zone of the coordinate' }),
    utcOffsetSeconds: z.number(),
    current: z.object({
      time: z.string().meta({ description: 'Local time (ISO 8601, no offset)' }),
      temperatureC: n,
      precipitationMm: n,
    }),
    daily: z.array(
      z.object({
        date: z.string(),
        temperatureMaxC: n,
        temperatureMinC: n,
        precipitationSumMm: n,
        precipitationProbabilityMaxPercent: n,
        sunrise: z.string().nullable().meta({ description: 'Local time (ISO 8601, no offset)' }),
        sunset: z.string().nullable().meta({ description: 'Local time (ISO 8601, no offset)' }),
      }),
    ),
  }),
  source: z.enum(['provider', 'cache']),
  fetchedAt: z.iso.datetime(),
  attribution: z.object({
    provider: z.string(),
    text: z.string(),
    url: z.string(),
    license: z.string(),
    licenseUrl: z.string(),
  }),
});
