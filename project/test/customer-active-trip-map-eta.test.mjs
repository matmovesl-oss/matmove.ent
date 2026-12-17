import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const map = await read('../src/components/ActiveTripMap.tsx');
const css = await read('../src/index.css');
const routing = await read('../src/lib/matmoveRouting.ts');

test('active trip map renders distinct, accessible driver and passenger markers on Google Maps', () => {
  assert.match(map, /makeTripMarker\(kind:/);
  assert.match(map, /Assigned driver vehicle/);
  assert.match(map, /Passenger location/);
  assert.ok(map.includes('el.className=`mm-trip-marker mm-trip-marker-${kind}`;'));
  assert.match(map, /driver:'<svg/);
  assert.match(map, /customer:'<svg/);
  assert.match(map, /new google\.maps\.marker\.AdvancedMarkerElement/);
  assert.match(map, /new google\.maps\.Polyline/);
  assert.match(map, /new google\.maps\.LatLngBounds/);
  assert.doesNotMatch(map, /maplibre|MapLibre|MatMoveMap/);
});

test('customer ETA uses fresh GPS and targets pickup before acceptance, destination afterwards', () => {
  assert.match(map, /trip\?\.locationState==='fresh'\?trip\.position:null/);
  assert.match(map, /trip\?\.status==='accepted'\?trip\.pickup:trip\?\.destination/);
  assert.match(map, /route\.durationSeconds/);
  assert.match(map, /route\.distanceKm/);
  assert.match(map, /Driver arriving in about/);
  assert.match(map, /Destination arrival in about/);
  assert.match(map, /ETA \$\{etaClock\}/);
  assert.match(map, /Waiting for the driver to share a fresh GPS location/);
  assert.match(map, /Arrival times use the latest fresh GPS location and a {matMoveRoutingProviderName} route based on OpenStreetMap road data/);
  assert.match(map, /requestMatMoveRoute/);
  assert.match(map, /route\.instructions/);
  assert.ok(map.includes('mode:matMoveRouteModeForVehicleType(vehicleType)'));
  assert.ok(map.includes('vehicleType]);'));
  assert.doesNotMatch(map, /DirectionsService|DistanceMatrixService|computeRoutes/);
  assert.match(routing, /VITE_GEOAPIFY_API_KEY/);
  assert.match(routing, /api\.geoapify\.com\/v1\/routing/);
  assert.match(routing, /matMoveRoutingProviderName/);
  assert.match(routing, /VITE_MATMOVE_ROUTING_URL/);
  assert.ok(routing.includes("url.searchParams.set('mode', mode)"));
  assert.match(map, /routeLines\.current/);
});

test('active trip marker styles remain distinct in light mode and respect reduced motion', async () => {
  const markerCss = await read('../src/components/MatMoveMap.css');
  assert.match(markerCss, /\.mm-trip-marker-driver/);
  assert.match(markerCss, /\.mm-trip-marker-customer/);
  assert.match(markerCss, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(css, /data-matmove-theme="dark"/);
});
