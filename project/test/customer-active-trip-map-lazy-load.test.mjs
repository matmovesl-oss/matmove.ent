import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('transactional trip maps use the shared Google Maps canvas while the branded district preview stays separate', async () => {
  const [map, matmoveMap, previewPage, rider, driver, merchant, mapStyle, routing, mapOptions] = await Promise.all([
    read('../src/components/ActiveTripMap.tsx'),
    read('../src/components/MatMoveMap.tsx'),
    read('../src/pages/MapLibrePreviewPage.tsx'),
    read('../src/pages/RiderDashboard.tsx'),
    read('../src/pages/DriverDashboard.tsx'),
    read('../src/pages/MerchantDashboard.tsx'),
    read('../src/lib/matmoveMapStyle.ts'),
    read('../src/lib/matmoveRouting.ts'),
    read('../src/lib/googleMapsOptions.ts'),
  ]);

  assert.match(map, /GoogleMapCanvas/);
  assert.match(map, /new google\.maps\.marker\.AdvancedMarkerElement/);
  assert.match(map, /new google\.maps\.Polyline/);
  assert.match(map, /onMapReady=\{handleMapReady\}/);
  assert.doesNotMatch(map, /maplibre|MapLibre|MatMoveMap/);

  assert.match(previewPage, /MatMove Branded Map/);
  assert.match(previewPage, /Sierra Leone vector tiles/);
  assert.match(previewPage, /Freetown/);
  assert.match(previewPage, /Bo/);
  assert.match(previewPage, /Makeni/);
  assert.ok(previewPage.includes('<MatMoveMap'));
  assert.match(previewPage, /Data licence/);
  assert.equal(previewPage.includes('Route.computeRoutes'), false);
  assert.equal(previewPage.includes('DirectionsService'), false);

  assert.match(matmoveMap, /VITE_MATMOVE_PMTILES_URL/);
  assert.match(matmoveMap, /onMapReady\?:/);
  assert.match(matmoveMap, /onMapError\?:/);
  assert.match(mapStyle, /MatMove Light City Map/);
  assert.match(mapStyle, /OpenStreetMap contributors/);
  assert.match(matmoveMap, /createMatMoveMapStyle/);

  assert.match(map, /requestMatMoveRoute/);
  assert.doesNotMatch(map, /DirectionsService|DistanceMatrixService|computeRoutes/);
  assert.match(routing, /VITE_GEOAPIFY_API_KEY/);
  assert.ok(routing.includes("url.searchParams.set('mode', mode)"));
  assert.match(routing, /api\.geoapify\.com\/v1\/routing/);
  assert.match(routing, /MIN_REQUEST_INTERVAL_MS = 1100/);

  assert.match(driver, /createMatMoveGoogleMapOptions/);
  assert.match(mapOptions, /zoomControl: false/);
  assert.match(mapOptions, /gestureHandling: 'greedy'/);
  assert.match(mapOptions, /strictBounds: true/);
  for (const [name, source] of [['Rider', rider], ['Driver', driver], ['Merchant', merchant]]) {
    assert.match(source, /ActiveTripMap/, name + ' keeps the active trip map');
    assert.equal(source.includes("from 'maplibre-gl'") || source.includes('from "maplibre-gl"'), false,
      name + ' must not eagerly import MapLibre with the dashboard');
  }
});
