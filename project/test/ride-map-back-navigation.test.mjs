import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const picker = readFileSync(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
const rider = readFileSync(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8');

test('full-screen Ride keeps a fixed Back arrow and exposes a separate edit-route action', () => {
  assert.match(picker, /mapFirst&&onBack/);
  assert.match(picker, /onClick=\{onBack\}/);
  assert.match(picker, /aria-label="Back to Home"/);
  assert.match(picker, /mapFirst&&bookingReady&&!editingRoute&&<div/);
  assert.match(picker, />Edit route<\/button>/);
  assert.doesNotMatch(picker, /aria-label="Back to plan your ride"/);
  assert.match(picker, /Route selected/);
});
test('returning to location planning preserves the selected pickup and destination', () => {
  assert.match(rider, /onBackToSelection=\{\(\) => \{ setRouteEditing\(true\); setViewMode\('new'\); setBookingSheetExpanded\(true\); \}\}/);
  assert.match(rider, /bookingReady=\{Boolean\(pickupCoords && destinationCoords && !routeEditing\)\}/);
  assert.match(rider, /setPickup\(selection\.pickup\?\.address/);
  assert.match(rider, /setDestination\(selection\.destination\?\.address/);
});
