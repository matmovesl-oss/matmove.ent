import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const gps = readFileSync(new URL('../src/lib/driverLocation.ts', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8');

test('driver online flow waits for a fresh high-accuracy GPS sample before the presence RPC', () => {
  assert.match(gps, /navigator\.geolocation\.watchPosition/);
  assert.match(gps, /enableHighAccuracy: true, maximumAge: 0/);
  assert.match(gps, /DRIVER_GPS_MAX_ACCURACY_METERS = 150/);
  assert.match(gps, /DRIVER_GPS_MAX_SAMPLE_AGE_MS = 30_000/);
  assert.match(gps, /accuracy <= DRIVER_GPS_MAX_ACCURACY_METERS/);
  assert.match(gps, /navigator\.geolocation\.clearWatch/);
  assert.match(dashboard, /getFreshDriverPosition\(/);
  assert.ok(dashboard.indexOf('getFreshDriverPosition(') < dashboard.indexOf("publishPresence('online'"));
});

test('driver sees GPS warm-up status and cannot submit repeated online requests while locating', () => {
  assert.match(dashboard, /setRideNotice\('Checking GPS accuracy/);
  assert.match(dashboard, /Improving GPS accuracy/);
  assert.match(dashboard, /aria-label=\{checkingGps \? 'Checking GPS'/);
  assert.match(dashboard, /disabled=\{checkingGps\}/);
  assert.match(dashboard, /checkingGps \? 'CHECKING GPS'/);
});
