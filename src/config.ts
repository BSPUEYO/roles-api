import { existsSync } from 'node:fs';
import { z } from 'zod';

function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().min(1).default('127.0.0.1'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  MONGODB_URI: z.string().min(1).default('mongodb://localhost:27017'),
  MONGODB_DB: z.string().min(1).default('roles'),
  OPEN_METEO_BASE_URL: z.url().default('https://api.open-meteo.com/v1'),
  OPEN_METEO_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  WEATHER_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).default(3600),
  DUPLICATE_RADIUS_METERS: z.coerce.number().positive().default(100),
  EDIT_LIMIT_TIMEZONE: z
    .string()
    .default('America/Sao_Paulo')
    .refine(isValidTimeZone, 'must be a valid IANA time zone'),
});

export type Env = z.infer<typeof envSchema>;

export interface AppConfig {
  port: number;
  host: string;
  logLevel: Env['LOG_LEVEL'];
  mongodbUri: string;
  mongodbDb: string;
  openMeteoBaseUrl: string;
  openMeteoTimeoutMs: number;
  /** 0 disables the weather cache. */
  weatherCacheTtlSeconds: number;
  duplicateRadiusMeters: number;
  editLimitTimeZone: string;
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
    logLevel: env.LOG_LEVEL,
    mongodbUri: env.MONGODB_URI,
    mongodbDb: env.MONGODB_DB,
    openMeteoBaseUrl: env.OPEN_METEO_BASE_URL.replace(/\/+$/, ''),
    openMeteoTimeoutMs: env.OPEN_METEO_TIMEOUT_MS,
    weatherCacheTtlSeconds: env.WEATHER_CACHE_TTL_SECONDS,
    duplicateRadiusMeters: env.DUPLICATE_RADIUS_METERS,
    editLimitTimeZone: env.EDIT_LIMIT_TIMEZONE,
  };
}

/** Loads `.env` from the current directory when present (real env vars take precedence). */
export function loadDotEnvIfPresent(path = '.env'): void {
  if (existsSync(path)) {
    process.loadEnvFile(path);
  }
}
