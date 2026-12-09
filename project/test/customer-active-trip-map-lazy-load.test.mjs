import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('MatMove MapLibre and PMTiles are lazy-loaded only when the active-trip map is mounted', async () => {
  const paths = [
    'src/components/ActiveTripMap.tsx',
    'src/components/MatMoveMap.tsx',
    'src/pages/RiderDashboard.tsx',
    'src/pages/DriverDashboard.tsx',
    'src/pages/MerchantDashboard.tsx',
  ];
  const [map, matmoveMap, rider, driver, merchant] = await Promise.all(
    paths.map(path => readFile(path, 'utf8'))
  );

  assert.match(map, /lazy\(\(\)\s*=>\s*import\(['"]@\/components\/MatMoveMap['"]\)\)/);
  assert.match(map, /void loadMapLibre\(\)\.then|loadMapLibre\(\)\.then/);
  assert.match(map, /import\(['"]maplibre-gl['"]\)/);
  assert.match(map, /onMapReady=\{handleMapReady\}/);
  assert.match(map, /onMapError=/);
  assert.doesNotMatch(map, /mapbox-gl|mapboxgl|loadMapbox/);
  assert.match(matmoveMap, /VITE_MATMOVE_PMTILES_URL/);
  assert.match(matmoveMap, /onMapReady\?:/);
  assert.match(matmoveMap, /onMapError\?:/);
  assert.match(map, /VITE_MAPBOX_TOKEN/);
  assert.match(map, /api\.mapbox\.com\/directions\/v5\/mapbox\/driving/,
    'Mapbox is retained only for road directions and ETA, not the map renderer');

  for (const [name, source] of [['Rider', rider], ['Driver', driver], ['Merchant', merchant]]) {
    assert.match(source, /ActiveTripMap/, name + ' keeps the active trip map');
    assert.doesNotMatch(source, /^import\s+.*from\s+['"]maplibre-gl['"]/m, name + ' must not eagerly import MapLibre with the dashboard');
  }
});
