import { z } from 'zod';
import { AppError } from '../shared/errors.js';

/**
 * RN-07 — Open-Meteo Forecast client (https://open-meteo.com/en/docs).
 * Free, no API key, non-commercial use, CC BY 4.0 attribution required.
 * The provider response is untrusted and is validated with Zod.
 */

export const OPEN_METEO_ATTRIBUTION = {
  provider: 'Open-Meteo',
  text: 'Weather data by Open-Meteo.com',
  url: 'https://open-meteo.com/',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
} as const;

const nullableNumber = z.number().nullable();

const providerResponseSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  timezone: z.string(),
  utc_offset_seconds: z.number(),
  current: z.object({
    time: z.string(),
    temperature_2m: nullableNumber,
    precipitation: nullableNumber,
  }),
  daily: z.object({
    time: z.array(z.string()),
    temperature_2m_max: z.array(nullableNumber),
    temperature_2m_min: z.array(nullableNumber),
    precipitation_sum: z.array(nullableNumber),
    precipitation_probability_max: z.array(nullableNumber),
    sunrise: z.array(z.string().nullable()),
    sunset: z.array(z.string().nullable()),
  }),
});

export interface DailyForecast {
  date: string;
  temperatureMaxC: number | null;
  temperatureMinC: number | null;
  precipitationSumMm: number | null;
  precipitationProbabilityMaxPercent: number | null;
  sunrise: string | null;
  sunset: string | null;
}

export interface Forecast {
  /** Grid-cell coordinate returned by Open-Meteo (the request uses the 2-decimal rounded coordinate). */
  latitude: number;
  longitude: number;
  /** IANA time zone of the place; sunrise/sunset/date are local times in this zone. */
  timezone: string;
  utcOffsetSeconds: number;
  current: {
    time: string;
    temperatureC: number | null;
    precipitationMm: number | null;
  };
  daily: DailyForecast[];
}

export interface WeatherProvider {
  getForecast(lat: number, lon: number): Promise<Forecast>;
}

export interface OpenMeteoClientOptions {
  baseUrl: string;
  timeoutMs: number;
  forecastDays?: number;
  fetchFn?: typeof fetch;
}

export class OpenMeteoClient implements WeatherProvider {
  private readonly fetchFn: typeof fetch;

  constructor(private readonly options: OpenMeteoClientOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
  }

  buildUrl(lat: number, lon: number): string {
    const params = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lon),
      current: 'temperature_2m,precipitation',
      daily:
        'temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset',
      timezone: 'auto',
      forecast_days: String(this.options.forecastDays ?? 7),
    });
    return `${this.options.baseUrl}/forecast?${params.toString()}`;
  }

  async getForecast(lat: number, lon: number): Promise<Forecast> {
    let response: Response;
    try {
      response = await this.fetchFn(this.buildUrl(lat, lon), {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(this.options.timeoutMs),
      });
    } catch (error) {
      const isTimeout =
        error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      if (isTimeout) {
        throw new AppError(
          504,
          'WEATHER_PROVIDER_TIMEOUT',
          `weather provider did not answer within ${this.options.timeoutMs} ms`,
        );
      }
      throw new AppError(502, 'WEATHER_PROVIDER_UNAVAILABLE', 'weather provider is unreachable');
    }

    if (response.status === 429) {
      const retryAfter = response.headers.get('retry-after');
      throw new AppError(
        503,
        'WEATHER_PROVIDER_RATE_LIMITED',
        'weather provider rate limit reached; try again later',
        { providerStatus: 429, ...(retryAfter ? { retryAfter } : {}) },
        { 'retry-after': retryAfter ?? '60' },
      );
    }
    if (response.status >= 500) {
      throw new AppError(
        502,
        'WEATHER_PROVIDER_UNAVAILABLE',
        'weather provider is temporarily unavailable',
        { providerStatus: response.status },
      );
    }
    if (!response.ok) {
      throw new AppError(
        502,
        'WEATHER_PROVIDER_BAD_RESPONSE',
        'weather provider rejected the request',
        { providerStatus: response.status },
      );
    }

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      throw new AppError(
        502,
        'WEATHER_PROVIDER_BAD_RESPONSE',
        'weather provider returned invalid JSON',
      );
    }
    const parsed = providerResponseSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        502,
        'WEATHER_PROVIDER_BAD_RESPONSE',
        'weather provider returned an unexpected payload',
      );
    }
    return mapForecast(parsed.data);
  }
}

function mapForecast(data: z.infer<typeof providerResponseSchema>): Forecast {
  const d = data.daily;
  return {
    latitude: data.latitude,
    longitude: data.longitude,
    timezone: data.timezone,
    utcOffsetSeconds: data.utc_offset_seconds,
    current: {
      time: data.current.time,
      temperatureC: data.current.temperature_2m,
      precipitationMm: data.current.precipitation,
    },
    daily: d.time.map((date, i) => ({
      date,
      temperatureMaxC: d.temperature_2m_max[i] ?? null,
      temperatureMinC: d.temperature_2m_min[i] ?? null,
      precipitationSumMm: d.precipitation_sum[i] ?? null,
      precipitationProbabilityMaxPercent: d.precipitation_probability_max[i] ?? null,
      sunrise: d.sunrise[i] ?? null,
      sunset: d.sunset[i] ?? null,
    })),
  };
}
