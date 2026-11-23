import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { MongoClient, type Db } from 'mongodb';
import { buildApp, ensureIndexes } from '../src/app.js';
import { loadConfig, type AppConfig } from '../src/config.js';
import { OpenMeteoClient, type WeatherProvider } from '../src/weather/open-meteo-client.js';

export function sampleOpenMeteoPayload() {
  return {
    latitude: -23.57,
    longitude: -46.63,
    timezone: 'America/Sao_Paulo',
    utc_offset_seconds: -10800,
    current: { time: '2026-11-23T07:30', temperature_2m: 23.5, precipitation: 0 },
    daily: {
      time: ['2026-11-23', '2026-11-24'],
      temperature_2m_max: [30.8, 31.7],
      temperature_2m_min: [21.3, 21.7],
      precipitation_sum: [4.8, 8.5],
      precipitation_probability_max: [97, null],
      sunrise: ['2026-11-23T05:11', '2026-11-24T05:11'],
      sunset: ['2026-11-23T18:34', '2026-11-24T18:35'],
    },
  };
}

/** Mutable fake clock to drive RN-05 and cache TTL deterministically. */
export class FakeClock {
  constructor(public current: Date) {}
  now = (): Date => new Date(this.current);
  set(iso: string): void {
    this.current = new Date(iso);
  }
}

/** Fake fetch for Open-Meteo: counts calls and lets each test choose the response. */
export class FakeOpenMeteo {
  calls: string[] = [];
  next: () => Response = () => Response.json(sampleOpenMeteoPayload());
  fetch = (async (url: string | URL | Request) => {
    this.calls.push(String(url));
    return this.next();
  }) as typeof fetch;
}

export interface TestContext {
  app: FastifyInstance;
  db: Db;
  clock: FakeClock;
  openMeteo: FakeOpenMeteo;
  close: () => Promise<void>;
}

/**
 * Integration tests run against a real MongoDB (MONGODB_URI, default localhost:27017),
 * each suite in a throwaway database that is dropped at the end.
 */
export async function createTestContext(overrides: Partial<AppConfig> = {}): Promise<TestContext> {
  const config: AppConfig = {
    ...loadConfig({
      MONGODB_URI: process.env.MONGODB_URI,
      MONGODB_DB: `roles_test_${randomUUID().slice(0, 8)}`,
    }),
    ...overrides,
  };
  const client = new MongoClient(config.mongodbUri, { serverSelectionTimeoutMS: 3000 });
  await client.connect();
  const db = client.db(config.mongodbDb);
  await ensureIndexes(db);

  const clock = new FakeClock(new Date('2026-11-23T12:00:00Z'));
  const openMeteo = new FakeOpenMeteo();
  const weatherProvider: WeatherProvider = new OpenMeteoClient({
    baseUrl: config.openMeteoBaseUrl,
    timeoutMs: 1000,
    fetchFn: openMeteo.fetch,
  });
  const app = await buildApp({ config, db, clock: clock.now, weatherProvider, logger: false });
  await app.ready();

  return {
    app,
    db,
    clock,
    openMeteo,
    close: async () => {
      await app.close();
      await db.dropDatabase();
      await client.close();
    },
  };
}

export const validPark = {
  name: 'Parque da Aclimação',
  category: 'park',
  environment: 'urban',
  location: { lat: -23.5735, lon: -46.6309 },
  description: 'Parque urbano com lago, pista de caminhada e muitas árvores.',
};
