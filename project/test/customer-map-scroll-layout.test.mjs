import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('map-first ride location picker uses a fixed full-screen map and a non-scrolling overlay panel', async () => {
  const source = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
  assert.match(source, /fixed inset-0 z-30 h-\[100dvh\]/);
  assert.match(source, /fixed inset-x-0 bottom-0 z-40/);
  assert.match(source, /overflow-visible/);
  assert.doesNotMatch(source, /overflow-y-auto overscroll-contain/);
  assert.match(source, /min-h-14/);
  assert.match(source, /min-h-12/);
  assert.match(source, /min-h-\[52px\]/);
  assert.match(source, /placeSearchDebounce/);
  assert.doesNotMatch(source, /MapScrollCue/);
  assert.match(source, /MatMoveMap/, 'the picker uses the shared MatMove renderer');
  const map = await readFile(new URL('../src/components/MatMoveMap.tsx', import.meta.url), 'utf8');
  assert.match(map, /scrollZoom: false/);
  assert.match(map, /touchZoomRotate: true/);
  assert.match(map, /dragPan: true/);
  assert.match(map, /cooperativeGestures: false/);
  assert.doesNotMatch(map, /cooperativeGestures: true/);
  assert.match(source, /mapFirst\?"fixed inset-0/);
  assert.doesNotMatch(source, /fixed inset-x-0 bottom-\[calc\(64px/);
  assert.doesNotMatch(source, /fixed bottom-\[calc\(82px/);
});

test('merchant wallet actions stay compact and accessible on phones and desktop', async () => {
  const source = await readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8');
  assert.match(source, /flex flex-nowrap items-center justify-between gap-2/);
  assert.match(source, /flex shrink-0 items-center gap-1\.5 whitespace-nowrap/);
  for (const action of ['Load wallet', 'Withdraw from wallet', 'Transfer between wallets']) {
    assert.ok(source.includes(`aria-label="${action}"`), `Missing accessible action label: ${action}`);
  }
  assert.ok((source.match(/min-h-10 min-w-10 shrink-0/g) || []).length >= 3, 'All three wallet actions must retain a non-shrinking mobile touch target');
  for (const label of ['Load', 'Withdraw', 'Transfer']) {
    assert.ok(source.includes(`<span className="hidden sm:inline">${label}</span>`), `Desktop label should remain visible for ${label}`);
  }
});

test('merchant ride booking panel stays in normal page flow and map keeps one-finger gestures', async () => {
  const merchant = await readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8');
  const picker = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
  assert.match(merchant, /relative z-30 mx-auto w-full max-w-5xl min-w-0/, 'merchant booking details should be inline');
  assert.doesNotMatch(merchant, /fixed inset-x-0 bottom-\[calc\(76px/, 'merchant booking details must not be fixed over the map');
  assert.doesNotMatch(merchant, /Drag or tap to expand or collapse ride booking panel/, 'merchant booking panel must not trap page scrolling');
  assert.match(picker, /MatMoveMap/, 'merchant booking uses the shared MatMove renderer');
  const map = await readFile(new URL('../src/components/MatMoveMap.tsx', import.meta.url), 'utf8');
  assert.match(map, /touchZoomRotate: true/, 'MapLibre touch gestures remain enabled');
  assert.match(map, /dragPan: true/, 'MapLibre panning remains enabled');
});

test('active-trip and driver map surfaces retain their contextual scroll cue while Ride planning stays fixed', async () => {
  const cue = await readFile(new URL('../src/components/MapScrollCue.tsx', import.meta.url), 'utf8');
  const picker = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
  const trip = await readFile(new URL('../src/components/ActiveTripMap.tsx', import.meta.url), 'utf8');
  const driver = await readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8');
  assert.match(cue, /aria-label="Scroll down to see more details below the map"/);
  assert.match(cue, /window\.scrollBy\(\{ top: distance, behavior: 'smooth' \}\)/);
  assert.match(cue, /absolute bottom-3 left-1\/2/);
  assert.doesNotMatch(picker, /MapScrollCue/);
  assert.match(trip, /MapScrollCue/);
  assert.match(driver, /MapScrollCue/);
});

test('cash-review information appears in Wallet payments, not Home or Ride', async () => {
  const rider = await readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8');
  const merchant = await readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8');
  for (const source of [rider, merchant]) {
    assert.match(source, /Cash payment review/);
    assert.match(source, /View payment case/);
    assert.match(source, /no cash settlement or refund has been recorded/i);
    assert.match(source, /Do not make a duplicate payment/i);
  }
  assert.match(rider, /activeSection === 'wallet' && \(/);
  assert.match(merchant, /activeSection === 'wallet' && \(/);
  assert.doesNotMatch(rider, /Review in Trips/);
  assert.doesNotMatch(merchant, /Review cash case in Trips/);
});
