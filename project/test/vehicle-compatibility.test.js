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
  assert.match(artwork, /onLoad=\{\(\) => setLoaded\(true\)\}/);
  assert.match(artwork, /onError=\{\(\) => \{ setFailed\(true\)/);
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
  assert.match(worker, /matmove-shell-v9/);
  assert.match(worker, /VEHICLE_ART_ASSETS/);
  assert.match(worker, /const cached = await cache\.match\(request\)/);
  assert.match(worker, /await cache\.put\(request, response\.clone\(\)\)/);
});


test('all four MatMove vehicle illustrations have distinct real-vehicle geometry and branded app decals', async () => {
  const files = ['keke', 'bike', 'car', 'van'];
  const artwork = await Promise.all(files.map((kind) =>
    readFile(new URL(`../public/matmove-${kind}.svg`, import.meta.url), 'utf8')
  ));
  for (const svg of artwork) {
    assert.match(svg, /viewBox="0 0 640 360"/);
    assert.match(svg, /data-artwork="matmove-transport-suite-v3"/);
    assert.match(svg, /#25963b/);
    assert.match(svg, /#2182ca/);
    assert.match(svg, /linearGradient/);
    assert.match(svg, /<filter id="shadow"/);
    assert.match(svg, /stroke-linecap="round"/);
  }
  assert.match(artwork[0], /three-wheel-auto-rickshaw/);
  assert.equal((artwork[0].match(/data-wheel-position=/g) || []).length, 3, 'keke must visibly have three wheels');
  assert.match(artwork[1], /two-wheel-motorcycle-engine/);
  assert.match(artwork[1], /data-wheel-position="front"/);
  assert.match(artwork[2], /four-wheel-modern-sedan/);
  assert.match(artwork[3], /high-roof-passenger-van/);
  assert.equal(new Set(artwork).size, 4, 'each vehicle must have its own distinct artwork');
  const component = await readFile(new URL('../src/components/VehicleArtwork.tsx', import.meta.url), 'utf8');
  assert.match(component, /mm-vehicle-art-brand/);
  assert.match(component, /src="\/logo\.jpg"/, 'vehicle decal must use the official MatMove logo asset');
});
