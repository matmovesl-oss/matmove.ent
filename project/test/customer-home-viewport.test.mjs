import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
const home = await readFile(new URL('../src/components/CustomerHome.tsx', import.meta.url), 'utf8');
const picker = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');

test('rider and merchant Home use a viewport-locked layout with dock clearance', () => {
  assert.match(app, /data-customer-home=\{activeSection === 'home' && role !== 'driver' \? 'true' : undefined\}/);
  assert.match(app, /mm-customer-home-content/);
  assert.match(home, /mm-home-carousel[^\n]*h-full min-h-0/);
  const ridePanel = home.slice(home.indexOf('mm-home-ride-panel'), home.indexOf('data-slide-index="1"'));
  assert.ok(ridePanel.includes('mm-home-pagination'), 'slide controls belong to Choose Your Vehicle');
  assert.doesNotMatch(home.slice(home.indexOf('data-slide-index="1"')), /mm-home-pagination/);
  assert.match(css, /\.portal-shell\[data-customer-home="true"\] \.mm-home-overview[\s\S]*?overflow-y: hidden !important/);
  assert.match(css, /padding-bottom: calc\(94px \+ env\(safe-area-inset-bottom/);
});

test('pickup GPS and map pinning controls live inside Plan Your Ride, not above the map', () => {
  const sheetStart = picker.indexOf("id={mapFirst?'mm-ride-location-sheet':undefined}");
  assert.ok(sheetStart >= 0);
  assert.ok(picker.indexOf('Use current location for pickup') > sheetStart);
  assert.ok(picker.indexOf('Choose on map') > sheetStart);
  assert.doesNotMatch(picker, /absolute left-\[4\.5rem\] right-4 top-\[calc\(env\(safe-area-inset-top\)\+14px\)\]/);
  assert.doesNotMatch(picker, /Tap map to place/);
  assert.match(picker, /setLocationSheetSnap\('half'\);/);
  assert.match(picker, /locationSheetSnap === 'collapsed'/);
  assert.ok(picker.includes('Place your ${activeTarget'));
  assert.match(picker, /Show address fields/);
});

test('driver dashboard remains independent of the customer Home viewport changes', () => {
  assert.match(app, /role === 'driver' && <Suspense fallback=\{null\}><DriverDashboard/);
  assert.match(app, /data-customer-home=\{activeSection === 'home' && role !== 'driver'/);
});
