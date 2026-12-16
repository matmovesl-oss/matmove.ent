import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Geoapify place search is explicit, global and uses map center only as a location bias', async () => {
  const source = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
  const geocoding = await readFile(new URL('../src/lib/matmoveGeocoding.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /includedRegionCodes/);
  assert.doesNotMatch(source, /componentRestrictions:\s*\{\s*country:\s*['"]SL/);
  assert.doesNotMatch(source, /region:\s*['"]SL['"]/);
  assert.match(source, /const center = map\.current\?\.getCenter\(\)/);
  assert.match(source, /searchMatMovePlaces\(query,/);
  assert.match(source, /bias: center \? \{ lat: center\.lat, lng: center\.lng \} : undefined/);
  assert.match(source, /placeSearchDebounce/);
  assert.match(source, /text\.trim\(\)\.length>=3/);
  assert.match(source, /searchAddress\(target\)/);
  assert.match(source, /role="listbox"/);
  assert.doesNotMatch(source, /SIERRA LEONE · LIVE MAP|Pickup · Destination/);
  assert.match(source, /matMoveGeocodingProviderName/);
  assert.match(source, /matMoveGeocodingProviderUrl/);
  assert.doesNotMatch(source, /google\.maps|Geocoder|AutocompleteSuggestion|Google Maps/);
  assert.match(geocoding, /VITE_GEOAPIFY_API_KEY/);
  assert.match(geocoding, /api\.geoapify\.com\/v1\/geocode\/autocomplete/);
  assert.ok(geocoding.includes("url.searchParams.set('text', query)"));
  assert.ok(geocoding.includes("url.searchParams.set('bias',"));
  assert.match(geocoding, /PHOTON_BASE_URL/);
  assert.match(geocoding, /GEOAPIFY_API_KEY\s*\?\s*'Geoapify'\s*:\s*'Photon'/);
  assert.match(geocoding, /MIN_REQUEST_INTERVAL_MS = 1100/);
  assert.match(geocoding, /CACHE_TTL_MS = 30_000/);
  const map = await readFile(new URL('../src/components/MatMoveMap.tsx', import.meta.url), 'utf8');
  assert.match(map, /minZoom:\s*4/);
});

test('customer picker reads only active MatMove-curated places and refreshes through Realtime', async () => {
  const source = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
  assert.match(source, /from\('matmove_map_places'\)/);
  assert.match(source, /\.eq\('is_active',true\)/);
  assert.match(source, /postgres_changes/);
  assert.match(source, /table:'matmove_map_places'/);
  assert.match(source, /matmovePlaces\.filter/);
  assert.match(source, /verified\.map\(place/);
  assert.match(source, /role="listbox"/);
  assert.match(source, /chooseMatMovePlace/);
  assert.match(source, /map\.current\?\.easeTo\(\{ center: \[position\.lng, position\.lat\]/);
});

test('MatMove places migration publishes active-only locations and restricts updates to dispatch permission', async () => {
  const migration = await readFile(new URL('../supabase/migrations/20261122025013_matmove_global_public_places_admin_directory_v1.sql', import.meta.url), 'utf8');
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /using\(is_active is true\)/i);
  assert.match(migration, /grant select \(id,name,category,address,city,region,country_code,latitude,longitude/);
  assert.match(migration, /public\.matmove_admin_can\('dispatch'\)/);
  assert.match(migration, /p_actor is distinct from auth\.uid\(\)/);
  assert.match(migration, /latitude between -90 and 90/);
  assert.match(migration, /longitude between -180 and 180/);
  assert.match(migration, /alter publication supabase_realtime add table public\.matmove_map_places/i);
});
