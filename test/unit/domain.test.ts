import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadConfig } from '../../src/config.js';
import { CATEGORIES, isEnvironmentAllowed } from '../../src/places/categories.js';
import { createPlaceBodySchema, updatePlaceBodySchema } from '../../src/places/schemas.js';
import { calendarDay, nextCalendarDay } from '../../src/shared/clock.js';
import { cacheKey, roundCoordinate } from '../../src/weather/cache.js';

const valid = {
  name: 'Parque da Aclimação',
  category: 'park',
  environment: 'urban',
  lat: -23.5735,
  lon: -46.6309,
  description: 'Parque urbano com lago e pista de caminhada.',
};

describe('RN-01 category × environment table', () => {
  it('has the 10 normative categories', () => assert.equal(CATEGORIES.length, 10));

  it('matches the scope table', () => {
    for (const c of ['trail', 'waterfall', 'peak', 'camp_site'] as const) {
      assert.equal(isEnvironmentAllowed(c, 'nature'), true);
      assert.equal(isEnvironmentAllowed(c, 'urban'), false);
    }
    for (const c of ['viewpoint', 'beach', 'nature_reserve', 'lake'] as const) {
      assert.equal(isEnvironmentAllowed(c, 'nature'), true);
      assert.equal(isEnvironmentAllowed(c, 'urban'), true);
    }
    for (const c of ['park', 'botanical_garden'] as const) {
      assert.equal(isEnvironmentAllowed(c, 'nature'), false);
      assert.equal(isEnvironmentAllowed(c, 'urban'), true);
    }
  });
});

describe('createPlaceBodySchema', () => {
  it('accepts a valid place and trims text', () => {
    const parsed = createPlaceBodySchema.parse({ ...valid, name: '  Parque da Aclimação  ' });
    assert.equal(parsed.name, 'Parque da Aclimação');
  });

  it('rejects an incompatible environment', () => {
    const result = createPlaceBodySchema.safeParse({ ...valid, environment: 'nature' });
    assert.equal(result.success, false);
    assert.deepEqual(result.error?.issues[0]?.path, ['environment']);
  });

  it('rejects missing fields, unknown fields and out-of-range coordinates', () => {
    assert.equal(
      createPlaceBodySchema.safeParse({ ...valid, description: undefined }).success,
      false,
    );
    assert.equal(createPlaceBodySchema.safeParse({ ...valid, id: 'x' }).success, false);
    assert.equal(createPlaceBodySchema.safeParse({ ...valid, lat: 91, lon: 0 }).success, false);
    assert.equal(createPlaceBodySchema.safeParse({ ...valid, lat: '1' }).success, false);
  });

  it('rejects empty (or blank) required text and accepts short descriptions', () => {
    assert.equal(createPlaceBodySchema.safeParse({ ...valid, name: '   ' }).success, false);
    assert.equal(createPlaceBodySchema.safeParse({ ...valid, description: '' }).success, false);
    assert.equal(
      createPlaceBodySchema.safeParse({ ...valid, description: 'Bonito' }).success,
      true,
    );
  });

  it('rejects oversized or control-character text', () => {
    assert.equal(
      createPlaceBodySchema.safeParse({ ...valid, name: 'x'.repeat(101) }).success,
      false,
    );
    assert.equal(
      createPlaceBodySchema.safeParse({ ...valid, name: 'Par\u0000que' }).success,
      false,
    );
    assert.equal(
      createPlaceBodySchema.safeParse({ ...valid, description: 'x'.repeat(281) }).success,
      false,
    );
  });
});

describe('updatePlaceBodySchema', () => {
  it('requires at least one field and rejects id changes', () => {
    assert.equal(updatePlaceBodySchema.safeParse({}).success, false);
    assert.equal(updatePlaceBodySchema.safeParse({ id: 'abc' }).success, false);
    assert.equal(updatePlaceBodySchema.safeParse({ name: 'Novo nome' }).success, true);
  });
});

describe('RN-05 calendar day', () => {
  it('uses the configured time zone', () => {
    // 02:00 UTC on Nov 24 is still Nov 23 in São Paulo (UTC-3).
    const instant = new Date('2026-11-24T02:00:00Z');
    assert.equal(calendarDay(instant, 'America/Sao_Paulo'), '2026-11-23');
    assert.equal(calendarDay(instant, 'UTC'), '2026-11-24');
  });

  it('computes the next day across month/year boundaries', () => {
    assert.equal(nextCalendarDay('2026-11-30'), '2026-12-01');
    assert.equal(nextCalendarDay('2026-12-31'), '2027-01-01');
  });
});

describe('RN-07 cache key', () => {
  it('rounds coordinates to 2 decimals', () => {
    assert.equal(roundCoordinate(-23.5735), -23.57);
    assert.equal(roundCoordinate(-0.001), 0);
    assert.equal(cacheKey(-23.5735, -46.6309), '-23.57,-46.63');
  });
});

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig({});
    assert.equal(config.duplicateRadiusMeters, 100);
    assert.equal(config.weatherCacheTtlSeconds, 3600);
  });

  it('fails fast on invalid values', () => {
    assert.throws(
      () => loadConfig({ WEATHER_CACHE_TTL_SECONDS: '0' }),
      /WEATHER_CACHE_TTL_SECONDS/,
    );
    assert.throws(() => loadConfig({ DUPLICATE_RADIUS_METERS: '-1' }), /DUPLICATE_RADIUS_METERS/);
  });
});
