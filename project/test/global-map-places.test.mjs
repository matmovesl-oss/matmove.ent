import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('place search is restricted to Sierra Leone and uses map centre only as a location bias', async () => {
  const source = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
  const geocoding = await readFile(new URL('../src/lib/matmoveGeocoding.ts', import.meta.url), 'utf8');
  const mapOptions = await readFile(new URL('../src/lib/googleMapsOptions.ts', import.meta.url), 'utf8');
  assert.match(source, /GoogleMapCanvas/);
  assert.match(source, /\.eq\('country_code','SL'\)/);
  assert.match(source, /const center = map\.current\?\.getCenter\(\)/);
  assert.match(source, /searchMatMovePlaces\(query,/);
  assert.match(source, /bias: center \? \{ lat: center\.lat\(\), lng: center\.lng\(\) \} : undefined/);
  assert.match(source, /placeSearchDebounce/);
  assert.match(source, /text\.trim\(\)\.length>=3/);
  assert.match(source, /searchAddress\(target\)/);
  assert.match(source, /role="listbox"/);
  assert.match(source, /matMoveGeocodingProviderName/);
  assert.match(source, /matMoveGeocodingProviderUrl/);
  assert.match(geocoding, /VITE_GEOAPIFY_API_KEY/);
  assert.match(geocoding, /api\.geoapify\.com\/v1\/geocode\/autocomplete/);
  assert.ok(geocoding.includes("url.searchParams.set('filter', 'countrycode:sl')"));
  assert.match(geocoding, /countryCode !== 'sl'/);
  assert.match(geocoding, /PHOTON_BASE_URL/);
  assert.match(mapOptions, /strictBounds: true/);
  assert.match(mapOptions, /MATMOVE_SIERRA_LEONE_MAP_BOUNDS/);
});

test('customer picker reads only active MatMove-curated Sierra Leone places and refreshes through Realtime', async () => {
  const source = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
  assert.match(source, /from\('matmove_map_places'\)/);
  assert.match(source, /\.eq\('is_active',true\)/);
  assert.match(source, /\.eq\('country_code','SL'\)/);
  assert.match(source, /postgres_changes/);
  assert.match(source, /table:'matmove_map_places'/);
  assert.match(source, /matmovePlaces\.filter/);
  assert.match(source, /verified\.map\(place/);
  assert.match(source, /role="listbox"/);
  assert.match(source, /chooseMatMovePlace/);
  assert.match(source, /map\.current\.panTo\(position\)/);
});

test('MatMove place directory remains protected by dispatch permission and RLS', async () => {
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
