import { existsSync } from 'node:fs';
import { z } from 'zod';

/**
 * RN-05 — time zone that defines the "day" of the daily edit limit (documented in
 * docs/decisions.md). Fixed by design: the scope requires it to be documented, not configurable.
 */
export const EDIT_LIMIT_TIME_ZONE = 'America/Sao_Paulo';

/** RN-07 — maximum wait for the Open-Meteo provider before answering 504. */
export const OPEN_METEO_TIMEOUT_MS = 5000;

/**
 * Environment variables expected by the scope (§4.2). PORT and HOST are optional HTTP-server
 * settings with safe defaults.
 */
const envSchema = z.object({
  // Aplicação
  MONGODB_URI: z.string().min(1).default('mongodb://localhost:27017'),
  MONGODB_DB: z.string().min(1).default('roles'),
  // Open-Meteo
  OPEN_METEO_BASE_URL: z.url().default('https://api.open-meteo.com/v1'),
  WEATHER_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  // Regras de negócio
  DUPLICATE_RADIUS_METERS: z.coerce.number().positive().default(100),
  // Servidor HTTP (opcionais)
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default('127.0.0.1'),
});

export interface AppConfig {
  port: number;
  host: string;
  mongodbUri: string;
  mongodbDb: string;
  openMeteoBaseUrl: string;
  weatherCacheTtlSeconds: number;
  duplicateRadiusMeters: number;
}

/** Parses and validates environment variables. Fails fast with a readable message. */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }
  const env = parsed.data;
  return {
    port: env.PORT,
    host: env.HOST,
    mongodbUri: env.MONGODB_URI,
    mongodbDb: env.MONGODB_DB,
    openMeteoBaseUrl: env.OPEN_METEO_BASE_URL.replace(/\/+$/, ''),
    weatherCacheTtlSeconds: env.WEATHER_CACHE_TTL_SECONDS,
    duplicateRadiusMeters: env.DUPLICATE_RADIUS_METERS,
  };
}

/** Loads `.env` from the current directory when present (real env vars take precedence). */
export function loadDotEnvIfPresent(path = '.env'): void {
  if (existsSync(path)) {
    process.loadEnvFile(path);
  }
}
