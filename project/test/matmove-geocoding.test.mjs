import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile(new URL('../src/lib/matmoveGeocoding.ts', import.meta.url), 'utf8');
let moduleInstance = 0;

async function loadGeocodingModule(baseUrl = 'https://photon.test.invalid') {
  const built = await transform(source, { loader: 'ts', format: 'esm', target: 'es2022' });
  const code = built.code.replace(
    'import.meta.env?.VITE_MATMOVE_GEOCODING_URL',
    JSON.stringify(baseUrl),
  ) + `\n// Isolated Photon test module instance ${++moduleInstance}`;
  assert.ok(!code.includes('import.meta.env?.VITE_MATMOVE_GEOCODING_URL'));
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

function photonFeature({
  name = 'Lumley Beach',
  street = 'Lumley Beach Road',
  city = 'Freetown',
  district = 'Western Area',
  state = 'Western Area',
  country = 'Sierra Leone',
  longitude = -13.2700,
  latitude = 8.4900,
  osmType = 'W',
  osmId = 123,
} = {}) {
  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [longitude, latitude] },
    properties: {
      name, street, city, district, state, country,
      osm_type: osmType, osm_id: osmId,
    },
  };
}

test('Photon search maps OpenStreetMap features to safe MatMove place selections', async () => {
  const { searchMatMovePlaces } = await loadGeocodingModule();
  const originalFetch = globalThis.fetch;
  let requestUrl;
  let requestOptions;
  globalThis.fetch = async (url, options) => {
    requestUrl = new URL(String(url));
    requestOptions = options;
    return new Response(JSON.stringify({
      features: [
        photonFeature(),
        photonFeature({
          name: 'Aberdeen Ferry Terminal',
          street: 'Cape Road',
          city: 'Freetown',
          longitude: -13.255,
          latitude: 8.500,
          osmType: 'N',
          osmId: 456,
        }),
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const places = await searchMatMovePlaces('  Lumley Beach  ', {
      bias: { lat: 8.48, lng: -13.23 },
    });
    assert.equal(requestUrl.origin, 'https://photon.test.invalid');
    assert.equal(requestUrl.pathname, '/api/');
    assert.equal(requestUrl.searchParams.get('q'), 'Lumley Beach');
    assert.equal(requestUrl.searchParams.get('limit'), '6');
    assert.equal(requestUrl.searchParams.get('lang'), 'en');
    assert.equal(requestUrl.searchParams.get('lat'), '8.48');
    assert.equal(requestUrl.searchParams.get('lon'), '-13.23');
    assert.equal(requestOptions.method, 'GET');
    assert.deepEqual(requestOptions.headers, { Accept: 'application/json' });
    assert.equal(requestOptions.referrerPolicy, 'strict-origin-when-cross-origin');
    assert.equal(places.length, 2);
    assert.deepEqual(places[0], {
      id: 'W:123',
      label: 'Lumley Beach, Lumley Beach Road, Freetown, Western Area, Sierra Leone',
      coordinates: [-13.27, 8.49],
    });
    assert.deepEqual(places[1].coordinates, [-13.255, 8.5]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Photon results reject invalid geometry and cache the same query in memory', async () => {
  const { searchMatMovePlaces } = await loadGeocodingModule();
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({
      features: [
        photonFeature(),
        photonFeature({ longitude: 190 }),
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] }, properties: { name: 'Not a point' } },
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

test('Photon searches validate input and surface provider rate limits', async () => {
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

test('simultaneous map components serialize Photon requests', async () => {
  const { searchMatMovePlaces } = await loadGeocodingModule();
  const originalFetch = globalThis.fetch;
  const times = [];
  globalThis.fetch = async () => {
    times.push(Date.now());
    return new Response(JSON.stringify({ features: [photonFeature()] }), {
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

test('place search is safely disabled when no Photon endpoint is configured', async () => {
  const { searchMatMovePlaces } = await loadGeocodingModule('');
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('unexpected fetch'); };
  try {
    await assert.rejects(searchMatMovePlaces('Freetown'), /not configured in this MatMove environment/);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('ride location picker shows Photon and OpenStreetMap attribution without Google Places content', async () => {
  const picker = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
  assert.match(picker, /searchMatMovePlaces/);
  assert.match(picker, /MatMove verified places/);
  assert.match(picker, /MatMove · Place search/);
  assert.match(picker, /github\.com\/komoot\/photon/);
  assert.match(picker, /openstreetmap\.org\/copyright/);
  assert.match(picker, /Pinned location/);
  assert.doesNotMatch(picker, /Geoapify|google\.maps|loadGoogleMaps|Geocoder|AutocompleteSuggestion|Google Maps/);
});
