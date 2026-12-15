import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile(new URL('../src/lib/matmoveRouting.ts', import.meta.url), 'utf8');
let moduleInstance = 0;

function encodeSigned(value) {
  let encoded = value < 0 ? ~(value << 1) : value << 1;
  let output = '';
  while (encoded >= 0x20) {
    output += String.fromCharCode((0x20 | (encoded & 0x1f)) + 63);
    encoded >>= 5;
  }
  return output + String.fromCharCode(encoded + 63);
}

function encodePolyline6(points) {
  let previousLat = 0;
  let previousLng = 0;
  let encoded = '';
  for (const [lng, lat] of points) {
    const scaledLat = Math.round(lat * 1_000_000);
    const scaledLng = Math.round(lng * 1_000_000);
    encoded += encodeSigned(scaledLat - previousLat);
    encoded += encodeSigned(scaledLng - previousLng);
    previousLat = scaledLat;
    previousLng = scaledLng;
  }
  return encoded;
}

async function loadRoutingModule() {
  const built = await transform(source, { loader: 'ts', format: 'esm', target: 'es2022' });
  const code = built.code.replace(
    'import.meta.env?.VITE_MATMOVE_ROUTING_URL',
    JSON.stringify('https://valhalla.test.invalid'),
  ) + `
// Isolated test module instance ${++moduleInstance}`;
  assert.ok(!code.includes('import.meta.env?.VITE_MATMOVE_ROUTING_URL'));
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

test('Valhalla polyline6 decoder returns valid GeoJSON-order coordinates', async () => {
  const { decodeValhallaPolyline6 } = await loadRoutingModule();
  const expected = [[-13.23, 8.48], [-13.22, 8.49], [-13.21, 8.50]];
  const encoded = encodePolyline6(expected);
  const decoded = decodeValhallaPolyline6(encoded);
  assert.equal(decoded.length, expected.length);
  decoded.forEach((point, index) => {
    assert.ok(Math.abs(point[0] - expected[index][0]) < 0.000001);
    assert.ok(Math.abs(point[1] - expected[index][1]) < 0.000001);
  });
  assert.deepEqual(decodeValhallaPolyline6(''), []);
  assert.throws(() => decodeValhallaPolyline6('!'), /Invalid route geometry/);
});

test('MatMove route adapter sends an identified, user-scoped Valhalla request and maps the route response', async () => {
  const { requestMatMoveRoute } = await loadRoutingModule();
  const originalFetch = globalThis.fetch;
  const routeCoordinates = [[-13.23, 8.48], [-13.22, 8.49], [-13.21, 8.50]];
  const shape = encodePolyline6(routeCoordinates);
  const calls = [];

  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return new Response(JSON.stringify({
      trip: {
        status: 0,
        status_message: 'Found route between points',
        summary: { length: 2.4, time: 420 },
        legs: [{
          shape,
          maneuvers: [
            { instruction: 'Head east on Main Street.' },
            { instruction: 'Turn right.' },
          ],
        }],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const route = await requestMatMoveRoute(
      { lat: 8.48, lng: -13.23 },
      { lat: 8.50, lng: -13.21 },
    );

    assert.equal(route.distanceKm, 2.4);
    assert.equal(route.durationSeconds, 420);
    assert.deepEqual(route.instructions, ['Head east on Main Street.', 'Turn right.']);
    assert.equal(route.coordinates.length, 3);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://valhalla.test.invalid/route');
    assert.equal(calls[0].options.method, 'POST');
    assert.equal(calls[0].options.headers['X-Client-Id'], 'matmove.space');

    const body = JSON.parse(calls[0].options.body);
    assert.deepEqual(body.locations, [
      { lat: 8.48, lon: -13.23, type: 'break' },
      { lat: 8.50, lon: -13.21, type: 'break' },
    ]);
    assert.equal(body.costing, 'auto');
    assert.equal(body.units, 'kilometers');
    assert.equal(body.language, 'en-GB');
    assert.equal(body.format, 'json');

    const cached = await requestMatMoveRoute(
      { lat: 8.48, lng: -13.23 },
      { lat: 8.50, lng: -13.21 },
    );
    assert.equal(cached, route);
    assert.equal(calls.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Valhalla adapter rejects invalid coordinates and unusable provider responses', async () => {
  const { requestMatMoveRoute } = await loadRoutingModule();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({
      trip: { status: 170, status_message: 'No path could be found', legs: [] },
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
      /No path could be found/,
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Valhalla route service is bounded, identifiable and does not use Google Routes', () => {
  assert.match(source, /MIN_REQUEST_INTERVAL_MS = 1100/);
  assert.match(source, /CACHE_TTL_MS = 20_000/);
  assert.match(source, /'X-Client-Id': CLIENT_ID/);
  assert.match(source, /decodeValhallaPolyline6/);
  assert.ok(source.includes("const ROUTING_BASE_URL = (import.meta.env?.VITE_MATMOVE_ROUTING_URL || '').trim();"));
  assert.doesNotMatch(source, /google\.maps|computeRoutes|DirectionsService/);
});

test('parallel map components share one serialized Valhalla request interval', async () => {
  const { requestMatMoveRoute } = await loadRoutingModule();
  const originalFetch = globalThis.fetch;
  const times = [];
  const shape = encodePolyline6([[-13.23, 8.48], [-13.22, 8.49], [-13.21, 8.50]]);
  globalThis.fetch = async () => {
    times.push(Date.now());
    return new Response(JSON.stringify({
      trip: {
        status: 0,
        summary: { length: 2.4, time: 420 },
        legs: [{ shape, maneuvers: [{ instruction: 'Continue.' }] }],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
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
