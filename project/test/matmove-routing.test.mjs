import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile(new URL('../src/lib/matmoveRouting.ts', import.meta.url), 'utf8');
let moduleInstance = 0;

async function loadRoutingModule(apiKey = 'test-geoapify-key') {
  const built = await transform(source, { loader: 'ts', format: 'esm', target: 'es2022' });
  const code = built.code.replace(
    'import.meta.env?.VITE_GEOAPIFY_API_KEY',
    JSON.stringify(apiKey),
  ) + `\n// Isolated Geoapify routing test module ${++moduleInstance}`;
  assert.ok(!code.includes('import.meta.env?.VITE_GEOAPIFY_API_KEY'));
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

function geoapifyFeature({
  geometry = {
    type: 'MultiLineString',
    coordinates: [
      [[-13.23, 8.48], [-13.22, 8.49]],
      [[-13.22, 8.49], [-13.21, 8.50]],
    ],
  },
  distance = 2400,
  distanceUnits = 'meters',
  time = 420,
  instructions = ['Head east on Main Street.', 'Turn right.'],
} = {}) {
  return {
    type: 'Feature',
    geometry,
    properties: {
      distance,
      distance_units: distanceUnits,
      time,
      legs: [{ steps: instructions.map(text => ({ instruction: { text } })) }],
    },
  };
}

test('Geoapify route adapter requests OSM driving route and validates GeoJSON geometry', async () => {
  const { requestMatMoveRoute } = await loadRoutingModule();
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: new URL(String(url)), options });
    return new Response(JSON.stringify({
      type: 'FeatureCollection',
      features: [geoapifyFeature()],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const route = await requestMatMoveRoute({ lat: 8.48, lng: -13.23 }, { lat: 8.50, lng: -13.21 });
    assert.equal(route.distanceKm, 2.4);
    assert.equal(route.durationSeconds, 420);
    assert.deepEqual(route.instructions, ['Head east on Main Street.', 'Turn right.']);
    assert.deepEqual(route.coordinates, [[-13.23, 8.48], [-13.22, 8.49], [-13.21, 8.5]]);
    assert.equal(calls.length, 1);
    const { url, options } = calls[0];
    assert.equal(url.origin, 'https://api.geoapify.com');
    assert.equal(url.pathname, '/v1/routing');
    assert.equal(url.searchParams.get('waypoints'), '8.48,-13.23|8.5,-13.21');
    assert.equal(url.searchParams.get('mode'), 'drive');
    assert.equal(url.searchParams.get('details'), 'instruction_details');
    assert.equal(url.searchParams.get('units'), 'metric');
    assert.equal(url.searchParams.get('format'), 'geojson');
    assert.equal(url.searchParams.get('apiKey'), 'test-geoapify-key');
    assert.equal(options.method, 'GET');
    assert.deepEqual(options.headers, { Accept: 'application/json' });
    assert.equal(options.referrerPolicy, 'strict-origin-when-cross-origin');

    const cached = await requestMatMoveRoute({ lat: 8.48, lng: -13.23 }, { lat: 8.50, lng: -13.21 });
    assert.equal(cached, route);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Geoapify adapter supports motorcycle modes and converts imperial distances safely', async () => {
  const { requestMatMoveRoute } = await loadRoutingModule();
  const originalFetch = globalThis.fetch;
  let requestedMode;
  globalThis.fetch = async url => {
    requestedMode = new URL(String(url)).searchParams.get('mode');
    return new Response(JSON.stringify({
      features: [geoapifyFeature({
        distance: 1,
        distanceUnits: 'miles',
        geometry: { type: 'LineString', coordinates: [[-13.23, 8.48], [-13.22, 8.49]] },
        instructions: ['Continue.'],
      })],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const route = await requestMatMoveRoute(
      { lat: 8.48, lng: -13.23 },
      { lat: 8.49, lng: -13.22 },
      { mode: 'motorcycle' },
    );
    assert.equal(requestedMode, 'motorcycle');
    assert.ok(Math.abs(route.distanceKm - 1.609344) < 0.000001);
    assert.deepEqual(route.instructions, ['Continue.']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Geoapify adapter rejects invalid coordinates and malformed route geometry', async () => {
  const { requestMatMoveRoute } = await loadRoutingModule();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({
      type: 'FeatureCollection',
      features: [geoapifyFeature({
        geometry: { type: 'LineString', coordinates: [[-13.23, 8.48], [200, 8.5]] },
      })],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    await assert.rejects(
      requestMatMoveRoute({ lat: 91, lng: -13 }, { lat: 8.5, lng: -13.2 }),
      /valid pickup and destination/,
    );
    assert.equal(calls, 0);
    await assert.rejects(
      requestMatMoveRoute({ lat: 8.47, lng: -13.25 }, { lat: 8.49, lng: -13.22 }),
      /outside valid map coordinates/,
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('routing is safely disabled when no Geoapify key is configured', async () => {
  const { requestMatMoveRoute } = await loadRoutingModule('');
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('unexpected fetch'); };
  try {
    await assert.rejects(
      requestMatMoveRoute({ lat: 8.48, lng: -13.23 }, { lat: 8.5, lng: -13.21 }),
      /not configured yet/,
    );
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('simultaneous map components serialize Geoapify routing calls below the provider rate limit', async () => {
  const { requestMatMoveRoute } = await loadRoutingModule();
  const originalFetch = globalThis.fetch;
  const times = [];
  globalThis.fetch = async () => {
    times.push(Date.now());
    return new Response(JSON.stringify({ features: [geoapifyFeature()] }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    await Promise.all([
      requestMatMoveRoute({ lat: 8.480001, lng: -13.230001 }, { lat: 8.500001, lng: -13.210001 }),
      requestMatMoveRoute({ lat: 8.481001, lng: -13.231001 }, { lat: 8.501001, lng: -13.211001 }),
    ]);
    assert.equal(times.length, 2);
    const elapsed = Math.abs(times[1] - times[0]);
    assert.ok(elapsed >= 1000, `Expected at least one second between provider requests, got ${elapsed}ms.`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Geoapify routing uses bounded caching and does not request Google or Valhalla content', () => {
  assert.match(source, /MIN_REQUEST_INTERVAL_MS = 1100/);
  assert.match(source, /CACHE_TTL_MS = 20_000/);
  assert.match(source, /VITE_GEOAPIFY_API_KEY/);
  assert.match(source, /api\.geoapify\.com\/v1\/routing/);
  assert.match(source, /searchParams\.set\('mode', mode\)/);
  assert.doesNotMatch(source, /valhalla|VITE_MATMOVE_ROUTING_URL|google\.maps|computeRoutes|DirectionsService/i);
});
