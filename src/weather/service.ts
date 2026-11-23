import type { FastifyBaseLogger } from 'fastify';
import type { Clock } from '../shared/clock.js';
import type { PlacesService } from '../places/service.js';
import { cacheKey, roundCoordinate, type WeatherCache } from './cache.js';
import {
  OPEN_METEO_ATTRIBUTION,
  type Forecast,
  type WeatherProvider,
} from './open-meteo-client.js';

export interface PlaceWeather {
  placeId: string;
  placeName: string;
  location: { lat: number; lon: number };
  forecast: Forecast;
  source: 'provider' | 'cache';
  fetchedAt: string;
  attribution: typeof OPEN_METEO_ATTRIBUTION;
}

export interface WeatherServiceOptions {
  cacheTtlSeconds: number;
  clock: Clock;
  logger: FastifyBaseLogger;
}

/** RN-07 — on-demand forecast for a place, with optional MongoDB cache. */
export class WeatherService {
  constructor(
    private readonly places: PlacesService,
    private readonly provider: WeatherProvider,
    private readonly cache: WeatherCache | null,
    private readonly options: WeatherServiceOptions,
  ) {}

  get cacheEnabled(): boolean {
    return this.cache !== null && this.options.cacheTtlSeconds > 0;
  }

  async getForPlace(id: string): Promise<PlaceWeather> {
    const place = await this.places.getDocument(id);
    const [lon, lat] = place.location.coordinates;
    const roundedLat = roundCoordinate(lat);
    const roundedLon = roundCoordinate(lon);
    const key = cacheKey(lat, lon);
    const now = this.options.clock();

    const base = {
      placeId: place._id.toHexString(),
      placeName: place.name,
      location: { lat, lon },
      attribution: OPEN_METEO_ATTRIBUTION,
    };

    if (this.cacheEnabled) {
      try {
        const cached = await this.cache!.get(key, now);
        if (cached) {
          return {
            ...base,
            forecast: cached.forecast,
            source: 'cache',
            fetchedAt: cached.fetchedAt.toISOString(),
          };
        }
      } catch (error) {
        // The cache is an optimization: never fail the request because of it.
        this.options.logger.warn({ err: error, key }, 'weather cache read failed');
      }
    }

    // Query the rounded coordinate so the cached value matches its key.
    const forecast = await this.provider.getForecast(roundedLat, roundedLon);

    if (this.cacheEnabled) {
      try {
        await this.cache!.set(key, forecast, now, this.options.cacheTtlSeconds);
      } catch (error) {
        this.options.logger.warn({ err: error, key }, 'weather cache write failed');
      }
    }

    return { ...base, forecast, source: 'provider', fetchedAt: now.toISOString() };
  }
}
