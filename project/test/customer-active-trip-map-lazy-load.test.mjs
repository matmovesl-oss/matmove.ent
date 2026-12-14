import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('MatMove MapLibre and PMTiles are lazy-loaded for map surfaces without eager dashboard imports', async () => {
  const paths = [
    'src/components/ActiveTripMap.tsx',
    'src/components/MatMoveMap.tsx',
    'src/pages/MapLibrePreviewPage.tsx',
    'src/pages/RiderDashboard.tsx',
    'src/pages/DriverDashboard.tsx',
    'src/pages/MerchantDashboard.tsx',
  ];
  const [map, matmoveMap, previewPage, rider, driver, merchant, mapStyle] = await Promise.all(
    [...paths, 'src/lib/matmoveMapStyle.ts'].map(path => readFile(path, 'utf8'))
  );

  assert.match(map, /lazy\(\(\)\s*=>\s*import\(['"]@\/components\/MatMoveMap['"]\)\)/);
  assert.match(map, /void loadMapLibre\(\)\.then|loadMapLibre\(\)\.then/);
  assert.match(map, /import\(['"]maplibre-gl['"]\)/);
  assert.match(map, /onMapReady=\{handleMapReady\}/);
  assert.match(map, /onMapError=/);
  assert.doesNotMatch(map, /mapbox-gl|mapboxgl|loadMapbox/);
  assert.match(previewPage, /MatMove Branded Map/);
  assert.match(previewPage, /Sierra Leone vector tiles/);
  assert.match(previewPage, /Freetown/);
  assert.match(previewPage, /Bo/);
  assert.match(previewPage, /Makeni/);
  assert.match(previewPage, /MatMoveMap/);
  assert.match(previewPage, /Data licence/);
  assert.doesNotMatch(previewPage, /Route\\.computeRoutes|DirectionsService|api\\.mapbox\\.com/);

  assert.match(matmoveMap, /VITE_MATMOVE_PMTILES_URL/);
  assert.match(matmoveMap, /onMapReady\?:/);
  assert.match(matmoveMap, /onMapError\?:/);
  assert.match(mapStyle, /name: 'MatMove Light City Map'/);
  assert.match(mapStyle, /Map data &copy;.*openstreetmap\.org\/copyright/);
  assert.match(mapStyle, /#f4fbf8/);
  assert.match(matmoveMap, /createMatMoveMapStyle\(archiveUrl\)/);
  assert.match(map, /loadGoogleMaps\(import\.meta\.env\.VITE_GOOGLE_MAPS_API_KEY/);
  assert.match(map, /google\.maps\.importLibrary\('routes'\)/);
  assert.match(map, /library\.Route\.computeRoutes/);
  assert.doesNotMatch(map, /VITE_MAPBOX_TOKEN|api\.mapbox\.com\/directions|DirectionsService/);

  for (const [name, source] of [['Rider', rider], ['Driver', driver], ['Merchant', merchant]]) {
    assert.match(source, /ActiveTripMap/, name + ' keeps the active trip map');
    assert.doesNotMatch(source, /^import\s+.*from\s+['"]maplibre-gl['"]/m, name + ' must not eagerly import MapLibre with the dashboard');
  }
});
