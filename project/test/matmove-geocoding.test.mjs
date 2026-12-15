import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile(new URL('../src/lib/matmoveGeocoding.ts', import.meta.url), 'utf8');
let moduleInstance = 0;

async function loadGeocodingModule(apiKey = 'test-geoapify-key') {
  const built = await transform(source, { loader: 'ts', format: 'esm', target: 'es2022' });
  const code = built.code.replace(
    'import.meta.env?.VITE_GEOAPIFY_API_KEY',
    JSON.stringify(apiKey),
  ) + `\n// Isolated Geoapify test module instance ${++moduleInstance}`;
  assert.ok(!code.includes('import.meta.env?.VITE_GEOAPIFY_API_KEY'));
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

function geoapifyFeature({
  label = 'Lumley Beach, Freetown, Western Area, Sierra Leone',
  longitude = -13.27,
  latitude = 8.49,
  placeId = '5123456789',
} = {}) {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [longitude, latitude] },
    properties: {
      formatted: label,
      place_id: placeId,
      name: 'Lumley Beach',
      city: 'Freetown',
      state: 'Western Area',
      country: 'Sierra Leone',
    },
  };
}

test('Geoapify autocomplete maps OSM place features into safe MatMove selections', async () => {
  const { searchMatMovePlaces } = await loadGeocodingModule();
  const originalFetch = globalThis.fetch;
  let requestUrl;
  let requestOptions;
  globalThis.fetch = async (url, options) => {
    requestUrl = new URL(String(url));
    requestOptions = options;
    return new Response(JSON.stringify({
      type: 'FeatureCollection',
      features: [
        geoapifyFeature(),
        geoapifyFeature({
          label: 'Aberdeen Ferry Terminal, Cape Road, Freetown, Sierra Leone',
          longitude: -13.255,
          latitude: 8.5,
          placeId: '5678',
        }),
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const places = await searchMatMovePlaces('  Lumley Beach  ', {
      bias: { lat: 8.48, lng: -13.23 },
    });
    assert.equal(requestUrl.origin, 'https://api.geoapify.com');
    assert.equal(requestUrl.pathname, '/v1/geocode/autocomplete');
    assert.equal(requestUrl.searchParams.get('text'), 'Lumley Beach');
    assert.equal(requestUrl.searchParams.get('limit'), '6');
    assert.equal(requestUrl.searchParams.get('lang'), 'en');
    assert.equal(requestUrl.searchParams.get('format'), 'geojson');
    assert.equal(requestUrl.searchParams.get('bias'), 'proximity:-13.23,8.48');
    assert.equal(requestUrl.searchParams.get('apiKey'), 'test-geoapify-key');
    assert.equal(requestOptions.method, 'GET');
    assert.deepEqual(requestOptions.headers, { Accept: 'application/json' });
    assert.equal(requestOptions.referrerPolicy, 'strict-origin-when-cross-origin');
    assert.equal(places.length, 2);
    assert.deepEqual(places[0], {
      id: '5123456789',
      label: 'Lumley Beach, Freetown, Western Area, Sierra Leone',
      coordinates: [-13.27, 8.49],
    });
    assert.deepEqual(places[1].coordinates, [-13.255, 8.5]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Geoapify results reject invalid geometry and cache the same query in memory', async () => {
  const { searchMatMovePlaces } = await loadGeocodingModule();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({
      features: [
        geoapifyFeature(),
        geoapifyFeature({ longitude: 190 }),
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { formatted: 'Not a point' } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [-13.2, 8.4] }, properties: {} },
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const first = await searchMatMovePlaces('Lumley Beach');
    const second = await searchMatMovePlaces('  lumley beach ');
    assert.equal(first.length, 1);
    assert.equal(second, first);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Geoapify searches validate input and surface provider rate limits', async () => {
  const { searchMatMovePlaces } = await loadGeocodingModule();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response('Too many requests', { status: 429 });
  };
  try {
    await assert.rejects(searchMatMovePlaces('  '), /at least three characters/);
    assert.equal(calls, 0);
    await assert.rejects(searchMatMovePlaces('Freetown'), /Place search is busy/);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('simultaneous map components serialize Geoapify search requests', async () => {
  const { searchMatMovePlaces } = await loadGeocodingModule();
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
      searchMatMovePlaces('Lumley Beach'),
      searchMatMovePlaces('Aberdeen Ferry'),
    ]);
    assert.equal(times.length, 2);
    const elapsed = Math.abs(times[1] - times[0]);
    assert.ok(elapsed >= 1000, `Expected at least one second between requests, got ${elapsed}ms.`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('place search is safely disabled when no Geoapify key is configured', async () => {
  const { searchMatMovePlaces } = await loadGeocodingModule('');
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('unexpected fetch'); };
  try {
    await assert.rejects(searchMatMovePlaces('Freetown'), /not configured yet/);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ride location picker shows provider attribution and no Google Places content', async () => {
  const picker = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
  assert.match(picker, /searchMatMovePlaces/);
  assert.match(picker, /MatMove verified places/);
  assert.match(picker, /MatMove · Place search/);
  assert.match(picker, /Search powered by/);
  assert.match(picker, /OpenStreetMap contributors/);
  assert.doesNotMatch(picker, /Photon|google\.maps|loadGoogleMaps|Geocoder|AutocompleteSuggestion|Google Maps/);
});
