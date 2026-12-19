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
  assert.match(source, /GoogleMapCanvas/, 'the picker uses the shared Google Maps canvas');
  const mapOptions = await readFile(new URL('../src/lib/googleMapsOptions.ts', import.meta.url), 'utf8');
  assert.match(mapOptions, /gestureHandling: 'greedy'/);
  assert.match(mapOptions, /zoomControl: false/);
  assert.match(mapOptions, /disableDefaultUI: true/);
  assert.match(source, /mapFirst\?"fixed inset-0/);
  assert.doesNotMatch(source, /fixed inset-x-0 bottom-\[calc\(64px/);
  assert.doesNotMatch(source, /fixed bottom-\[calc\(82px/);
});


test('map-first ride planning keeps pickup and destination fields available and advances straight to vehicle selection after preview', async () => {
  const source = await readFile(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
  const rider = await readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /mapFirst && editingRoute && locationSheetSnap === 'collapsed' \? null/, 'the map-first sheet must not hide the address fields behind a collapsed-state prompt');
  assert.ok(source.includes("setLocationSheetSnap('half');}} className={`inline-flex"), 'choosing a map pin keeps the address sheet accessible');
  assert.match(source, /if \(layout === 'map-first'\) \{\s*setEditingRoute\(false\);\s*setLocationSheetSnap\('half'\);\s*onRouteEditingChange\?\.\(false\);/);
  assert.match(rider, /bookingReady=\{Boolean\(pickupCoords && destinationCoords && !routeEditing\)\}/);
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
  assert.match(picker, /GoogleMapCanvas/, 'merchant booking uses the shared Google Maps canvas');
  const mapOptions = await readFile(new URL('../src/lib/googleMapsOptions.ts', import.meta.url), 'utf8');
  assert.match(mapOptions, /gestureHandling: 'greedy'/, 'Google Maps supports one-finger panning and pinch zoom');
  assert.match(mapOptions, /zoomControl: false/, 'the map has no zoom buttons');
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

test('cash payment review opens its own read-only Wallet screen for riders and merchants', async () => {
  const [rider, merchant, review] = await Promise.all([
    readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/CashPaymentReview.tsx', import.meta.url), 'utf8'),
  ]);
  for (const [source, role] of [[rider, 'rider'], [merchant, 'merchant']]) {
    assert.match(source, /activeSection === 'wallet' && \(/);
    assert.match(source, /Cash payment review/);
    assert.match(source, /CashPaymentReview/);
    assert.match(source, /cashReviewOpen/);
    assert.match(source, /setCashReviewOpen\(true\)/);
    assert.match(source, new RegExp(`role="${role}"`));
    assert.doesNotMatch(source, /Review in Trips|Review cash case in Trips/);
  }
  assert.match(review, /Do not send another payment/);
  assert.match(review, /No cash cases need review/);
  assert.match(review, /MatMove completes its verification/);
});

test('role dashboards and Trips use silent backend reads without visible loading spinners', async () => {
  const [rider, driver, merchant, trips, cash, catalog] = await Promise.all([
    readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/TripHistory.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/CashPaymentReview.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/ProductCatalog.tsx', import.meta.url), 'utf8'),
  ]);

  for (const source of [rider, driver, merchant]) {
    assert.doesNotMatch(source, /SkeletonBlock|SkeletonList|animate-pulse|animate-spin|Loader2|LoaderCircle/,
      'role dashboards must not show loading skeletons or spinner icons');
  }
  assert.doesNotMatch(rider, /Loading products…|Loading your cart…|Checking cash collection availability…/);
  assert.doesNotMatch(driver, /Loading radar map/);
  assert.doesNotMatch(merchant, /Loading active trip|Loading more orders…/);
  assert.doesNotMatch(trips, /RefreshCw|animate-spin|Loader2|Loading more trips…/);
  assert.doesNotMatch(cash, /RefreshCw|animate-spin|Loader2/);

  // Keep the actual backend reads, realtime updates and retry paths.
  assert.match(rider, /void fetchCart\(\)/);
  assert.match(rider, /void fetchShopProducts\(\)/);
  assert.match(rider, /walletFetch\(/);
  assert.match(driver, /requestsLoading/);
  assert.match(driver, /setRequestsLoading\(false\)/);
  assert.match(merchant, /fetchProducts/);
  assert.match(merchant, /fetchOrders/);
  assert.match(trips, /postgres_changes/);
  assert.match(trips, /void refresh\(\)/);
  assert.match(cash, /postgres_changes/);
  assert.match(cash, /void load\(\)/);

  // The inventory title sits in its own header, not on the fieldset border.
  assert.match(catalog, /<header className="mb-5 rounded-2xl border border-emerald-100 bg-gradient-to-r from-emerald-50\/90 via-white to-sky-50\/80 px-4 py-4 shadow-sm">[\s\S]*<h2 id="merchant-product-form-title"/);
  assert.match(catalog, /aria-labelledby="merchant-product-form-title"/);
  assert.doesNotMatch(catalog, /<legend/);
});
