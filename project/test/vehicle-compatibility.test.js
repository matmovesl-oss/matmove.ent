import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  assertRideVehicleCompatibility,
  normalizeMatMoveVehicleType,
} from '../server/vehicle-compatibility.js';

test('normalizes every approved MatMove vehicle category and its onboarding label', () => {
  assert.equal(normalizeMatMoveVehicleType('Motorbike (Okada)'), 'bike');
  assert.equal(normalizeMatMoveVehicleType('bike'), 'bike');
  assert.equal(normalizeMatMoveVehicleType('Tricycle (Keke)'), 'keke');
  assert.equal(normalizeMatMoveVehicleType('keke'), 'keke');
  assert.equal(normalizeMatMoveVehicleType('Kekeh'), 'keke');
  assert.equal(normalizeMatMoveVehicleType('Car'), 'car');
  assert.equal(normalizeMatMoveVehicleType('SUV'), 'car');
  assert.equal(normalizeMatMoveVehicleType('Van / Truck'), 'van');
  assert.equal(normalizeMatMoveVehicleType('minibus'), 'van');
});

test('accepts only the same requested and registered vehicle category', () => {
  assert.equal(
    assertRideVehicleCompatibility(
      { vehicle_type: 'bike' },
      { vehicle_type: 'Motorbike (Okada)' }
    ),
    'bike'
  );
  assert.throws(
    () => assertRideVehicleCompatibility(
      { vehicle_type: 'car' },
      { vehicle_type: 'Tricycle (Keke)' }
    ),
    /request requires a car vehicle/i
  );
});

test('fails closed when either side has no verified vehicle category', () => {
  assert.throws(
    () => assertRideVehicleCompatibility({ vehicle_type: null }, { vehicle_type: 'Car' }),
    /no verified vehicle category/i
  );
  assert.throws(
    () => assertRideVehicleCompatibility({ vehicle_type: 'car' }, {}),
    /vehicle type is missing or unverified/i
  );
});

test('digital and cash ride acceptance both use the shared server guard', async () => {
  const [digital, cash, driver] = await Promise.all([
    readFile(new URL('../server/ride-payments.js', import.meta.url), 'utf8'),
    readFile(new URL('../server/cash-ride-payments.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8'),
  ]);
  assert.match(digital, /assertRideVehicleCompatibility\(booking, profile\)/);
  assert.match(cash, /assertRideVehicleCompatibility\(booking, profile\)/);
  assert.match(cash, /vehicle_type/);
  assert.match(driver, /const vehicleBlockReason =/);
  assert.match(driver, /vehicleBlockReason\(r\)/);
});


test('customer vehicle choices use the shared MatMove artwork without duplicate name icons', async () => {
  const [dashboard, styles] = await Promise.all([
    readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/VehicleSelection.css', import.meta.url), 'utf8'),
  ]);
  const start = dashboard.indexOf('<div className="space-y-3" hidden={routeEditing}>');
  const end = dashboard.indexOf('<p className="text-xs leading-5 text-slate-500">Choose pickup and destination', start);
  assert.ok(start >= 0 && end > start, 'vehicle selection section should remain present');
  const selector = dashboard.slice(start, end);
  assert.match(selector, /<VehicleArtwork type={v} variant="compact"/);
  assert.match(selector, /mm-ride-vehicle-choice/);
  assert.match(selector, /mm-ride-vehicle-name mt-1 block/);
  assert.doesNotMatch(selector, /VehicleIcon|<Bike\b|<Truck\b|<CarFront\b/);
  assert.match(styles, /\.mm-ride-vehicle-choice\.is-selected/);
  assert.match(styles, /\.mm-ride-vehicle-visual/);
  assert.match(styles, /prefers-reduced-motion/);
});


test('ride vehicle artwork has a load skeleton, a safe fallback, and responsive press feedback', async () => {
  const [artwork, styles, selector] = await Promise.all([
    readFile(new URL('../src/components/VehicleArtwork.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/VehicleSelection.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
  ]);
  assert.match(artwork, /mm-vehicle-art-skeleton/);
  assert.match(artwork, /onLoad=\{handleLoad\}/);
  assert.match(artwork, /onError=\{handleError\}/);
  assert.match(artwork, /data-load-state=/);
  assert.match(styles, /mm-vehicle-art-shimmer/);
  assert.match(styles, /\.mm-ride-vehicle-choice:active/);
  assert.match(styles, /prefers-reduced-motion/);
  assert.match(selector, /selectVehicleType\(v\)/);
});

test('ride vehicle preference updates optimistically and replays the latest offline choice', async () => {
  const hook = await readFile(new URL('../src/lib/useVehicleSelection.ts', import.meta.url), 'utf8');
  assert.match(hook, /setVehicleType\(nextVehicleType\)/);
  assert.match(hook, /matmove:vehicle-selection:last:v1:/);
  assert.match(hook, /matmove:vehicle-selection:queue:v1:/);
  assert.match(hook, /navigator\.onLine === false/);
  assert.match(hook, /replayOfflineChoice/);
  assert.match(hook, /addEventListener\('online', replayOfflineChoice\)/);
  assert.match(hook, /localStorage\.removeItem\(key\)/);
});

test('ride request submission remains server-confirmed while vehicle preference can be queued offline', async () => {
  const [dashboard, requestHook, worker] = await Promise.all([
    readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/lib/useTripRequest.ts', import.meta.url), 'utf8'),
    readFile(new URL('../public/sw.js', import.meta.url), 'utf8'),
  ]);
  assert.match(dashboard, /if \(!networkOnline\).*Your ride request has not been sent/s);
  assert.match(requestHook, /localStorage\.setItem\(key, JSON\.stringify\(body\)\)/);
  assert.match(requestHook, /matmove_create_customer_trip/);
  assert.match(worker, /matmove-shell-v10/);
  assert.match(worker, /VEHICLE_ART_ASSETS/);
  assert.match(worker, /const cached = await cache\.match\(request\)/);
  assert.match(worker, /await cache\.put\(request, response\.clone\(\)\)/);
});


test('all four approved vehicle assets are independent transparent WebP files and the shared UI mapping uses them', async () => {
  const kinds = ['car', 'keke', 'bike', 'van'];
  const assets = await Promise.all(kinds.map((kind) =>
    readFile(new URL(`../public/vehicles/matmove-vehicle-${kind}.webp`, import.meta.url))
  ));
  for (const asset of assets) {
    assert.equal(asset.subarray(0, 4).toString(), 'RIFF');
    assert.equal(asset.subarray(8, 12).toString(), 'WEBP');
    assert.equal(asset.subarray(12, 16).toString(), 'VP8X');
    assert.ok((asset[20] & 0x10) !== 0, 'each WebP must preserve transparency');
  }
  assert.equal(new Set(assets.map(asset => asset.toString('base64'))).size, 4, 'each vehicle must be a separate asset');
  const [component, worker] = await Promise.all([
    readFile(new URL('../src/components/VehicleArtwork.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../public/sw.js', import.meta.url), 'utf8'),
  ]);
  assert.match(component, /MATMOVE_VEHICLE_ASSETS/);
  assert.match(component, /MATMOVE_VEHICLE_LABELS/);
  assert.doesNotMatch(component, /mm-vehicle-art-brand|logo\.jpg/);
  for (const kind of kinds) {
    assert.match(component, new RegExp(`/vehicles/matmove-vehicle-${kind}\\.webp`));
    assert.match(worker, new RegExp(`/vehicles/matmove-vehicle-${kind}\\.webp`));
  }
});


test('vehicle artwork eagerly loads in the ride selector and handles cached iOS image completion', async () => {
  const artwork = await readFile(new URL('../src/components/VehicleArtwork.tsx', import.meta.url), 'utf8');
  assert.match(artwork, /loading="eager"/);
  assert.match(artwork, /fetchPriority=\{variant === 'compact' \? 'auto' : 'high'\}/);
  assert.match(artwork, /image\?\.complete/);
  assert.match(artwork, /image\.naturalWidth > 0/);
  assert.match(artwork, /onLoad=\{handleLoad\}/);
  assert.match(artwork, /onError=\{handleError\}/);
});

test('sign-in and onboarding car animations face the direction of travel', async () => {
  const auth = await readFile(new URL('../src/components/AuthShell.tsx', import.meta.url), 'utf8');
  // The source car artwork faces left. Mirror it horizontally while letting
  // animateMotion supply the path heading; never rotate it upside down.
  assert.doesNotMatch(auth, /rotate="auto-reverse"/);
  assert.equal((auth.match(/rotate="auto"/g) || []).length, 2);
  assert.equal((auth.match(/transform="scale\(-1 1\)"/g) || []).length, 2);
  assert.match(auth, /MATMOVE_VEHICLE_ASSETS\.car/);
});
