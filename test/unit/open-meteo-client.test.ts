import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppError } from '../../src/shared/errors.js';
import { OpenMeteoClient } from '../../src/weather/open-meteo-client.js';
import { sampleOpenMeteoPayload } from '../helpers.js';

function clientReturning(response: Response | (() => Promise<Response>)) {
  const fetchFn = (async () =>
    typeof response === 'function' ? response() : response.clone()) as typeof fetch;
  return new OpenMeteoClient({ baseUrl: 'https://example.test/v1', timeoutMs: 50, fetchFn });
}

async function expectAppError(promise: Promise<unknown>, status: number, code: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, status);
    assert.equal(error.code, code);
    return true;
  });
}

describe('OpenMeteoClient', () => {
  it('builds the forecast URL with the required variables', () => {
    const url = new URL(clientReturning(new Response('{}')).buildUrl(-23.57, -46.63));
    assert.equal(url.pathname, '/v1/forecast');
    assert.equal(url.searchParams.get('latitude'), '-23.57');
    assert.match(url.searchParams.get('daily') ?? '', /precipitation_sum/);
    assert.match(url.searchParams.get('daily') ?? '', /sunrise/);
    assert.match(url.searchParams.get('daily') ?? '', /sunset/);
    assert.match(url.searchParams.get('current') ?? '', /temperature_2m/);
  });

  it('maps a successful response', async () => {
    const client = clientReturning(Response.json(sampleOpenMeteoPayload()));
    const forecast = await client.getForecast(-23.57, -46.63);
    assert.equal(forecast.timezone, 'America/Sao_Paulo');
    assert.equal(forecast.daily.length, 2);
    assert.equal(forecast.daily[0]?.sunrise, '2026-11-23T05:11');
    assert.equal(forecast.current.temperatureC, 23.5);
  });

  it('maps provider 429 to 503 with Retry-After', async () => {
    const client = clientReturning(
      new Response('{"error":true}', { status: 429, headers: { 'retry-after': '120' } }),
    );
    await assert.rejects(client.getForecast(0, 0), (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.statusCode, 503);
      assert.equal(error.code, 'WEATHER_PROVIDER_RATE_LIMITED');
      assert.equal(error.headers?.['retry-after'], '120');
      return true;
    });
  });

  it('maps provider 5xx to 502', async () => {
    await expectAppError(
      clientReturning(new Response('oops', { status: 503 })).getForecast(0, 0),
      502,
      'WEATHER_PROVIDER_UNAVAILABLE',
    );
  });

  it('maps provider 4xx to 502 bad response', async () => {
    await expectAppError(
      clientReturning(new Response('{"error":true}', { status: 400 })).getForecast(0, 0),
      502,
      'WEATHER_PROVIDER_BAD_RESPONSE',
    );
  });

  it('rejects unexpected payloads', async () => {
    await expectAppError(
      clientReturning(Response.json({ hello: 'world' })).getForecast(0, 0),
      502,
      'WEATHER_PROVIDER_BAD_RESPONSE',
    );
  });

  it('maps timeouts to 504', async () => {
    const fetchFn = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })) as typeof fetch;
    const client = new OpenMeteoClient({ baseUrl: 'https://x.test', timeoutMs: 20, fetchFn });
    await expectAppError(client.getForecast(0, 0), 504, 'WEATHER_PROVIDER_TIMEOUT');
  });

  it('maps network errors to 502', async () => {
    const fetchFn = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    const client = new OpenMeteoClient({ baseUrl: 'https://x.test', timeoutMs: 20, fetchFn });
    await expectAppError(client.getForecast(0, 0), 502, 'WEATHER_PROVIDER_UNAVAILABLE');
  });
});
