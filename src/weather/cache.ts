import type { Collection, Db } from 'mongodb';
import type { Forecast } from './open-meteo-client.js';

export const WEATHER_CACHE_COLLECTION = 'weather_cache';

export interface WeatherCacheDocument {
  /** Rounded coordinate key, e.g. "-23.57,-46.63". */
  _id: string;
  forecast: Forecast;
  fetchedAt: Date;
  /** TTL index target: MongoDB removes the document after this instant. */
  expiresAt: Date;
}

/** Rounds to 2 decimal places (~1.1 km), as defined by RN-07. */
export function roundCoordinate(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function cacheKey(lat: number, lon: number): string {
  return `${roundCoordinate(lat).toFixed(2)},${roundCoordinate(lon).toFixed(2)}`;
}

/**
 * Optional RN-07 optimization: forecast cache in MongoDB with a 1 h TTL per rounded coordinate.
 *
 * The TTL index uses `expireAfterSeconds: 0` on `expiresAt`, so changing
 * WEATHER_CACHE_TTL_SECONDS never conflicts with an existing index. Because the TTL monitor
 * runs only every ~60 s (removal is not exact), reads also check `expiresAt > now`.
 */
export class WeatherCache {
  private readonly collection: Collection<WeatherCacheDocument>;

  constructor(db: Db) {
    this.collection = db.collection<WeatherCacheDocument>(WEATHER_CACHE_COLLECTION);
  }

  async ensureIndexes(): Promise<void> {
    await this.collection.createIndex(
      { expiresAt: 1 },
      { name: 'expiresAt_ttl', expireAfterSeconds: 0 },
    );
  }

  async get(key: string, now: Date): Promise<WeatherCacheDocument | null> {
    return this.collection.findOne({ _id: key, expiresAt: { $gt: now } });
  }

  async set(key: string, forecast: Forecast, now: Date, ttlSeconds: number): Promise<void> {
    await this.collection.replaceOne(
      { _id: key },
      { forecast, fetchedAt: now, expiresAt: new Date(now.getTime() + ttlSeconds * 1000) },
      { upsert: true },
    );
  }
}
