import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Sierra Leone map consumes official Admin-2 GeoJSON and verified driving directions', async () => {
  const map = await readFile(new URL('../src/components/SierraLeoneMap.tsx', import.meta.url), 'utf8');
  const sourceScript = await readFile(new URL('../scripts/fetch-sierra-leone-districts.mjs', import.meta.url), 'utf8');
  assert.match(sourceScript, /CC BY-IGO/);
  assert.match(sourceScript, /Government of Sierra Leone/);
  assert.match(sourceScript, /SOURCE_SHA256/);
  assert.match(sourceScript, /validateDistrictFeatureCollection/);
  assert.match(map, /\/data\/sierra-leone-districts\.geojson/);
  assert.match(map, /mm-sl-districts/);
  assert.match(map, /mm-sl-district-fill/);
  assert.match(map, /mm-sl-district-borders/);
  assert.match(map, /mm-sl-district-labels/);
  assert.match(map, /setFeatureState/);
  assert.match(map, /directions\/v5\/mapbox\/driving/);
  assert.match(map, /geometries: 'geojson'/);
  assert.match(map, /overview: 'full'/);
  assert.match(map, /verifiedRoadGeometry: true/);
  assert.match(map, /setMapState\(current => current === 'loading' \? 'error' : current\)/);
  assert.match(map, /mapLoadTimer/);
  assert.match(map, /animateMotion/);
  assert.match(map, /routePath/);
  assert.match(map, /vehicleImages/);
  assert.ok(map.includes('/matmove-car.svg'));
  assert.ok(map.includes('compact?: boolean;'));
  for (const district of ['Kambia','Karene','Koinadugu','Falaba','Bombali','Port Loko','Western Area Urban','Western Area Rural','Tonkolili','Kono','Kailahun','Moyamba','Bo','Bonthe','Pujehun','Kenema']) {
    assert.ok(map.includes("'" + district + "'"), 'Missing district ' + district);
  }
});

test('public landing and customer home reuse the same map; live trip tracking stays authorised', async () => {
  const landing = await readFile(new URL('../src/pages/LandingPage.tsx', import.meta.url), 'utf8');
  const home = await readFile(new URL('../src/components/CustomerHomeMap.tsx', import.meta.url), 'utf8');
  const tracking = await readFile(new URL('../src/components/ActiveTripMap.tsx', import.meta.url), 'utf8');
  const map = await readFile(new URL('../src/components/SierraLeoneMap.tsx', import.meta.url), 'utf8');
  assert.match(landing, /SierraLeoneMap/);
  assert.match(landing, /activeService=\{activeService\}/);
  assert.match(home, /SierraLeoneMap/);
  assert.match(tracking, /tripLocationRpc/);
  assert.match(tracking, /validateTripSnapshot/);
  assert.match(tracking, /matmove_customer_trip_location/);
  assert.match(map, /not live tracking/i);
});

test('district and service exploration are accessible and five requested routes use road directions', async () => {
  const map = await readFile(new URL('../src/components/SierraLeoneMap.tsx', import.meta.url), 'utf8');
  const landing = await readFile(new URL('../src/pages/LandingPage.tsx', import.meta.url), 'utf8');
  for (const service of ['Rides','Delivery','Cargo','Travel']) assert.ok(landing.includes("name:'" + service + "'"));
  for (const route of ["from: 'Freetown', to: 'Bo'","from: 'Freetown', to: 'Makeni'","from: 'Freetown', to: 'Kenema'","from: 'Bo', to: 'Kenema'","from: 'Makeni', to: 'Koidu'"]) assert.ok(map.includes(route), 'Missing route ' + route);
  assert.match(map, /aria-pressed=\{selected\}/);
  assert.match(map, /DISTRICT EXPLORER/);
  assert.match(map, /lockViewport\?: boolean/);
  assert.match(landing, /lockViewport/);
  assert.match(map, /if \(!lockViewport\) created\.addControl/);
  assert.match(map, /scrollZoom: !lockViewport/);
  assert.match(map, /touchZoomRotate: !lockViewport/);
  assert.match(map, /\{!lockViewport &&/);
  assert.match(map, /fitBounds\(countryBounds/);
  assert.match(map, /districtBounds\(districts\)/);
  assert.match(map, /Services in \{selectedDistrict\}/);
  assert.match(map, /hoveredDistrict/);
  assert.match(map, /SERVICE_DETAILS\[activeService\]/);
});

test('landing and authentication screens preserve map sizing and light-mode contrast', async () => {
  const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
  const auth = await readFile(new URL('../src/components/AuthShell.tsx', import.meta.url), 'utf8');
  assert.match(css, /\.mm-geospatial-landing \.mm-sierra-map-canvas\s*\{[^}]*width:\s*100%\s*!important/s);
  const landing = await readFile(new URL('../src/pages/LandingPage.tsx', import.meta.url), 'utf8');
  assert.match(landing, /mm-geo-hero-badge/);
  assert.match(landing, /mm-geo-map-status-label/);
  assert.match(landing, /mm-geo-map-district-prompt/);
  assert.match(auth, /mm-auth-brand-mobile/);
  assert.match(auth, /mm-auth-back-button/);
  assert.doesNotMatch(auth, /useCustomerAppearance|resolvedMode|setMode|Switch to .*appearance|<Sun|<Moon/);
  assert.doesNotMatch(css, /data-matmove-theme=\"dark\"/);
  assert.match(css, /\.mm-geospatial-landing :is\(h1, h2, h3, h4, h5, h6\)[\s\S]*?color: #087b5a !important/);
  assert.match(css, /\.mm-geospatial-landing \.mm-geo-hero-copy h1 span[\s\S]*?color: #1599c8 !important/);
});

test('MapLibre landing routes use the shared Google Maps Directions service and the configured Google key', async () => {
  const map = await readFile(new URL('../src/components/SierraLeoneMapLibre.tsx', import.meta.url), 'utf8');
  const loader = await readFile(new URL('../src/lib/googleMapsLoader.ts', import.meta.url), 'utf8');
  const picker = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
  const driver = await readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8');
  assert.match(map, /loadGoogleMaps\(apiKey\)/);
  assert.match(map, /VITE_GOOGLE_MAPS_API_KEY/);
  const sdkLoad = map.indexOf('void loadGoogleMaps(apiKey).then(() => {');
  const request = map.indexOf('const request: google.maps.DirectionsRequest = {');
  const travelMode = map.indexOf('travelMode: google.maps.TravelMode.DRIVING');
  const directionsService = map.indexOf('new google.maps.DirectionsService()');
  assert.ok(sdkLoad >= 0 && request > sdkLoad && travelMode > sdkLoad && directionsService > sdkLoad,
    'Google Maps runtime objects and enums must be accessed only after the SDK loader resolves');
  assert.equal(map.slice(0, sdkLoad).includes('google.maps.TravelMode'), false);
  assert.match(map, /new google\.maps\.DirectionsService\(\)/);
  assert.match(map, /google\.maps\.TravelMode\.DRIVING/);
  assert.match(map, /overview_path/);
  assert.match(map, /Google Maps Directions driving route/);
  assert.doesNotMatch(map, /VITE_MAPBOX_TOKEN|api\.mapbox\.com\/directions/);
  assert.match(loader, /maps\.googleapis\.com\/maps\/api\/js/);
  assert.doesNotMatch(picker, /@\/lib\/googleMapsLoader|google\.maps|Geocoder|AutocompleteSuggestion/);
  assert.match(driver, /@\/lib\/googleMapsLoader/);
  assert.doesNotMatch(picker, /export function loadGoogleMaps/);
});
