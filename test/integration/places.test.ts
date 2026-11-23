import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import {
  createTestContext,
  sampleOpenMeteoPayload,
  validPark,
  type TestContext,
} from '../helpers.js';

let ctx: TestContext;

before(async () => {
  ctx = await createTestContext();
});
after(async () => {
  await ctx?.close();
});
beforeEach(async () => {
  await ctx.db.collection('places').deleteMany({});
  await ctx.db.collection('weather_cache').deleteMany({});
  ctx.clock.set('2026-11-23T12:00:00Z');
  ctx.openMeteo.calls = [];
  ctx.openMeteo.next = () => Response.json(sampleOpenMeteoPayload());
});

async function createPlace(body: Record<string, unknown> = validPark) {
  return ctx.app.inject({ method: 'POST', url: '/places', payload: body });
}

describe('RN-01 — create', () => {
  it('creates a place and stores a GeoJSON Point [lon, lat]', async () => {
    const res = await createPlace();
    assert.equal(res.statusCode, 201);
    const body = res.json();
    assert.match(body.id, /^[0-9a-f]{24}$/);
    assert.equal(res.headers.location, `/places/${body.id}`);
    assert.deepEqual(body.location, validPark.location);
    assert.equal(body.lastEditedAt, null);

    const stored = await ctx.db.collection('places').findOne({});
    assert.deepEqual(stored?.location, { type: 'Point', coordinates: [-46.6309, -23.5735] });
  });

  it('has a 2dsphere index on location', async () => {
    const indexes = await ctx.db.collection('places').indexes();
    assert.ok(indexes.some((index) => index.key.location === '2dsphere'));
  });

  it('rejects an environment incompatible with the category', async () => {
    const res = await createPlace({ ...validPark, environment: 'nature' });
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().error.code, 'VALIDATION_ERROR');
  });

  it('rejects missing required fields', async () => {
    for (const field of ['name', 'category', 'environment', 'location', 'description']) {
      const body: Record<string, unknown> = { ...validPark };
      delete body[field];
      const res = await createPlace(body);
      assert.equal(res.statusCode, 400, `missing ${field}`);
    }
  });

  it('rejects malformed JSON with a structured error', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/places',
      headers: { 'content-type': 'application/json' },
      payload: '{"name":',
    });
    assert.equal(res.statusCode, 400);
    assert.ok(res.json().error.code);
  });
});

describe('RN-02 — public read', () => {
  it('lists with pagination and filters', async () => {
    await createPlace();
    await createPlace({
      name: 'Trilha da Pedra Grande',
      category: 'trail',
      environment: 'nature',
      location: { lat: -23.4, lon: -46.6 },
      description: 'Trilha de nível moderado com vista da cidade.',
    });

    const all = (await ctx.app.inject({ url: '/places' })).json();
    assert.equal(all.total, 2);
    assert.equal(all.page, 1);

    const trails = (await ctx.app.inject({ url: '/places?category=trail' })).json();
    assert.equal(trails.total, 1);
    assert.equal(trails.data[0].category, 'trail');

    const page2 = (await ctx.app.inject({ url: '/places?limit=1&page=2' })).json();
    assert.equal(page2.data.length, 1);
    assert.equal(page2.totalPages, 2);

    const bad = await ctx.app.inject({ url: '/places?limit=1000' });
    assert.equal(bad.statusCode, 400);
  });

  it('gets one place, 404 for missing and 400 for malformed id', async () => {
    const created = (await createPlace()).json();
    assert.equal(
      (await ctx.app.inject({ url: `/places/${created.id}` })).json().name,
      validPark.name,
    );
    const missing = await ctx.app.inject({ url: '/places/000000000000000000000000' });
    assert.equal(missing.statusCode, 404);
    assert.equal(missing.json().error.code, 'PLACE_NOT_FOUND');
    assert.equal((await ctx.app.inject({ url: '/places/abc' })).statusCode, 400);
  });
});

describe('RN-03 — duplicates', () => {
  it('rejects a similar name of the same category within 100 m (scenario: ~40 m)', async () => {
    await createPlace();
    const res = await createPlace({
      ...validPark,
      name: 'Parque Aclimacao',
      location: { lat: -23.5738, lon: -46.6307 },
    });
    assert.equal(res.statusCode, 409);
    const { error } = res.json();
    assert.equal(error.code, 'DUPLICATE_PLACE');
    assert.ok(error.details.distanceMeters > 30 && error.details.distanceMeters < 50);
  });

  it('allows the same name farther than 100 m', async () => {
    await createPlace();
    const res = await createPlace({ ...validPark, location: { lat: -23.5755, lon: -46.6309 } }); // ~220 m
    assert.equal(res.statusCode, 201);
  });

  it('allows a different category at the same spot', async () => {
    await createPlace();
    const res = await createPlace({ ...validPark, category: 'lake', name: 'Lago da Aclimação' });
    assert.equal(res.statusCode, 201);
  });

  it('allows a different name at the same spot', async () => {
    await createPlace();
    const res = await createPlace({ ...validPark, name: 'Parque Ibirapuera' });
    assert.equal(res.statusCode, 201);
  });
});

describe('RN-04 / RN-05 — edit with daily limit', () => {
  it('edits once per day (America/Sao_Paulo) and keeps the id', async () => {
    const created = (await createPlace()).json();
    const first = await ctx.app.inject({
      method: 'PATCH',
      url: `/places/${created.id}`,
      payload: { description: 'Parque com lago, pedalinho e pista de caminhada.' },
    });
    assert.equal(first.statusCode, 200);
    assert.equal(first.json().id, created.id);
    assert.equal(first.json().description, 'Parque com lago, pedalinho e pista de caminhada.');

    const second = await ctx.app.inject({
      method: 'PATCH',
      url: `/places/${created.id}`,
      payload: { name: 'Parque Aclimação' },
    });
    assert.equal(second.statusCode, 409);
    assert.equal(second.json().error.code, 'EDIT_LIMIT_REACHED');
    assert.equal(second.json().error.details.nextEditAllowedOn, '2026-11-24');

    // 23:59 in São Paulo (02:59 UTC next day) is still the same day.
    ctx.clock.set('2026-11-24T02:59:00Z');
    const sameDay = await ctx.app.inject({
      method: 'PATCH',
      url: `/places/${created.id}`,
      payload: { name: 'Parque Aclimação' },
    });
    assert.equal(sameDay.statusCode, 409);

    // Next local day.
    ctx.clock.set('2026-11-24T03:00:00Z');
    const nextDay = await ctx.app.inject({
      method: 'PATCH',
      url: `/places/${created.id}`,
      payload: { name: 'Parque Aclimação' },
    });
    assert.equal(nextDay.statusCode, 200);
  });

  it('enforces RN-01 on the merged result and rejects id changes', async () => {
    const created = (await createPlace()).json();
    const incompatible = await ctx.app.inject({
      method: 'PATCH',
      url: `/places/${created.id}`,
      payload: { environment: 'nature' },
    });
    assert.equal(incompatible.statusCode, 400);

    const idChange = await ctx.app.inject({
      method: 'PATCH',
      url: `/places/${created.id}`,
      payload: { id: '000000000000000000000000' },
    });
    assert.equal(idChange.statusCode, 400);

    const empty = await ctx.app.inject({
      method: 'PATCH',
      url: `/places/${created.id}`,
      payload: {},
    });
    assert.equal(empty.statusCode, 400);

    // Rejected edits do not consume the daily edit.
    const ok = await ctx.app.inject({
      method: 'PATCH',
      url: `/places/${created.id}`,
      payload: { category: 'lake', environment: 'nature', name: 'Lago da Aclimação' },
    });
    assert.equal(ok.statusCode, 200);
  });

  it('only one of two concurrent edits succeeds', async () => {
    const created = (await createPlace()).json();
    const edit = (description: string) =>
      ctx.app.inject({ method: 'PATCH', url: `/places/${created.id}`, payload: { description } });
    const results = await Promise.all([
      edit('Primeira descrição válida.'),
      edit('Segunda descrição válida.'),
    ]);
    const codes = results.map((r) => r.statusCode).sort();
    assert.deepEqual(codes, [200, 409]);
  });

  it('rejects an edit that would create a duplicate', async () => {
    await createPlace();
    const other = (
      await createPlace({
        ...validPark,
        name: 'Parque Ibirapuera',
        location: { lat: -23.58, lon: -46.65 },
      })
    ).json();
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: `/places/${other.id}`,
      payload: { name: 'Parque Aclimação', location: { lat: -23.5736, lon: -46.6309 } },
    });
    assert.equal(res.statusCode, 409);
    assert.equal(res.json().error.code, 'DUPLICATE_PLACE');
  });

  it('returns 404 when editing a missing place', async () => {
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: '/places/000000000000000000000000',
      payload: { name: 'Qualquer' },
    });
    assert.equal(res.statusCode, 404);
  });
});

describe('RN-06 — delete', () => {
  it('hard-deletes a place', async () => {
    const created = (await createPlace()).json();
    const res = await ctx.app.inject({ method: 'DELETE', url: `/places/${created.id}` });
    assert.equal(res.statusCode, 204);
    assert.equal(await ctx.db.collection('places').countDocuments(), 0);
    const again = await ctx.app.inject({ method: 'DELETE', url: `/places/${created.id}` });
    assert.equal(again.statusCode, 404);
  });
});

describe('RN-07 — weather', () => {
  it('returns the forecast with attribution and caches it for 1 h per rounded coordinate', async () => {
    const created = (await createPlace()).json();

    const first = await ctx.app.inject({ url: `/places/${created.id}/weather` });
    assert.equal(first.statusCode, 200);
    const body = first.json();
    assert.equal(body.source, 'provider');
    assert.equal(body.attribution.license, 'CC BY 4.0');
    assert.equal(body.forecast.daily[0].sunrise, '2026-11-23T05:11');
    assert.equal(ctx.openMeteo.calls.length, 1);
    const url = new URL(ctx.openMeteo.calls[0]!);
    assert.equal(url.searchParams.get('latitude'), '-23.57');
    assert.equal(url.searchParams.get('longitude'), '-46.63');

    const second = await ctx.app.inject({ url: `/places/${created.id}/weather` });
    assert.equal(second.json().source, 'cache');
    assert.equal(ctx.openMeteo.calls.length, 1);

    ctx.clock.set('2026-11-23T13:00:01Z'); // > 1 h later
    const third = await ctx.app.inject({ url: `/places/${created.id}/weather` });
    assert.equal(third.json().source, 'provider');
    assert.equal(ctx.openMeteo.calls.length, 2);

    const ttl = (await ctx.db.collection('weather_cache').indexes()).find(
      (i) => i.name === 'expiresAt_ttl',
    );
    assert.equal(ttl?.expireAfterSeconds, 0);
  });

  it('maps provider 429 to 503 with Retry-After', async () => {
    const created = (await createPlace()).json();
    ctx.openMeteo.next = () => new Response('{}', { status: 429 });
    const res = await ctx.app.inject({ url: `/places/${created.id}/weather` });
    assert.equal(res.statusCode, 503);
    assert.equal(res.json().error.code, 'WEATHER_PROVIDER_RATE_LIMITED');
    assert.ok(res.headers['retry-after']);
  });

  it('maps provider 5xx to 502', async () => {
    const created = (await createPlace()).json();
    ctx.openMeteo.next = () => new Response('down', { status: 500 });
    const res = await ctx.app.inject({ url: `/places/${created.id}/weather` });
    assert.equal(res.statusCode, 502);
    assert.equal(res.json().error.code, 'WEATHER_PROVIDER_UNAVAILABLE');
  });

  it('returns 404 for a missing place without calling the provider', async () => {
    const res = await ctx.app.inject({ url: '/places/000000000000000000000000/weather' });
    assert.equal(res.statusCode, 404);
    assert.equal(ctx.openMeteo.calls.length, 0);
  });
});

describe('Operational', () => {
  it('serves health, OpenAPI and a structured 404', async () => {
    assert.deepEqual((await ctx.app.inject({ url: '/health' })).json(), {
      status: 'ok',
      database: 'up',
    });
    const spec = (await ctx.app.inject({ url: '/docs/json' })).json();
    assert.equal(spec.openapi, '3.1.0');
    assert.ok(spec.paths['/places']);
    assert.ok(spec.paths['/places/{id}/weather']);
    const notFound = await ctx.app.inject({ url: '/nope' });
    assert.equal(notFound.statusCode, 404);
    assert.equal(notFound.json().error.code, 'ROUTE_NOT_FOUND');
  });
});
