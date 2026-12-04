import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Sierra Leone marketing map uses Mapbox country geometry and actual road directions', async () => {
  const map = await readFile(new URL('../src/components/SierraLeoneMap.tsx', import.meta.url), 'utf8');
  assert.match(map, /mapbox:\/\/mapbox\.country-boundaries-v1/);
  assert.match(map, /'source-layer': 'country_boundaries'/);
  assert.match(map, /iso_3166_1/);
  assert.match(map, /'SL'/);
  assert.match(map, /directions\/v5\/mapbox\/driving/);
  assert.match(map, /geometries: 'geojson'/);
  assert.match(map, /overview: 'full'/);
  assert.match(map, /validLine/);
  assert.match(map, /prefers-reduced-motion/);
  assert.match(map, /StaticSierraLeoneMap/);
  assert.match(map, /mm-sierra-map-fallback-wrap/);
  assert.match(map, /setMapState\(current => current === 'loading' \? 'error' : current\)/);
  assert.match(map, /mapLoadTimer/);
  assert.match(map, /animateMotion/);
  assert.match(map, /Town markers provide geographic context only/);
  assert.doesNotMatch(map, /Math\.random/);
  assert.doesNotMatch(map, /navigator\.geolocation/);
  for (const town of ['Freetown','Waterloo','Hastings','Aberdeen','Lumley','Port Loko','Makeni','Bo','Kenema','Koidu','Kabala','Moyamba','Pujehun','Lunsar']) {
    assert.ok(map.includes("name: '" + town + "'"), 'Missing grounded place: ' + town);
  }
});

test('Public landing and customer home reuse one geographic map; live tracking remains a separate authorised flow', async () => {
  const landing = await readFile(new URL('../src/pages/LandingPage.tsx', import.meta.url), 'utf8');
  const home = await readFile(new URL('../src/components/CustomerHomeMap.tsx', import.meta.url), 'utf8');
  const map = await readFile(new URL('../src/components/SierraLeoneMap.tsx', import.meta.url), 'utf8');
  const tracking = await readFile(new URL('../src/components/ActiveTripMap.tsx', import.meta.url), 'utf8');
  assert.match(landing, /SierraLeoneMap/);
  assert.match(home, /SierraLeoneMap/);
  assert.match(map, /Illustrative · not live tracking/);
  assert.match(home, /SierraLeoneMap routeIndex/);
  assert.match(tracking, /tripLocationRpc/);
  assert.match(tracking, /validateTripSnapshot/);
  assert.match(tracking, /matmove_customer_trip_location/);
});

test('Geographic markers and route choices remain selectable and visibly non-operational', async () => {
  const map = await readFile(new URL('../src/components/SierraLeoneMap.tsx', import.meta.url), 'utf8');
  const home = await readFile(new URL('../src/components/CustomerHomeMap.tsx', import.meta.url), 'utf8');
  assert.match(map, /setSelectedPlaceName/);
  assert.match(map, /aria-pressed/);
  assert.match(map, /fitBounds/);
  assert.match(home, /Share route/);
  assert.match(home, /Pause vehicle/);
  assert.match(home, /Open ride map/);
  assert.match(home, /confirmed service coverage/);
});


test('illustrative route markers match their transport type', async () => {
  const map = await readFile(new URL('../src/components/SierraLeoneMap.tsx', import.meta.url), 'utf8');
  assert.match(map, /export function vehicleMarkerMarkup/);
  assert.match(map, /markerElement\.dataset\.vehicle = preset\.vehicle/);
  assert.match(map, /markerElement\.innerHTML = vehicleMarkerMarkup\(preset\.vehicle\)/);
  assert.match(map, /Illustrative ' \+ vehicleLabel\(preset\.vehicle\)/);
  for (const vehicle of ['car', 'keke', 'van', 'okada']) {
    assert.match(map, new RegExp("vehicle: '" + vehicle + "'"));
    assert.match(map, new RegExp('(?:^|\\n)\\s*' + vehicle + ':'));
  }
  assert.match(map, /An illustrative short city journey by motorcycle/);
  assert.match(map, /Illustrative · not live tracking/);
});
