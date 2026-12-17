import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const picker = readFileSync(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
const activeTrip = readFileSync(new URL('../src/components/ActiveTripMap.tsx', import.meta.url), 'utf8');

test('pickup GPS is user-triggered from Plan Your Ride and keeps a concise manual fallback', () => {
  assert.match(picker, /aria-label="Use current location for pickup"/);
  assert.match(picker, /onClick=\{\(\)=>\{selectTarget\('pickup'\);locate\(true\);setLocationSheetSnap\('half'\);\}\}/);
  assert.ok(picker.indexOf('aria-label="Use current location for pickup"') > picker.indexOf("id={mapFirst?'mm-ride-location-sheet':undefined}"));
  assert.ok(picker.includes('title="Choose on map"'));
  assert.doesNotMatch(picker, /Tap map to place/);
  assert.match(picker, /Chrome could not access your iPhone location/);
  assert.match(picker, /enter pickup manually/);
  assert.doesNotMatch(picker, /navigator\.permissions\?\.query/);
  assert.doesNotMatch(picker, /locate\(false\)/);
});

test('pickup GPS retries with network-assisted location after a GPS error', () => {
  assert.match(picker, /Trying the phone’s network-assisted location/);
  assert.match(picker, /enableHighAccuracy: false, timeout: 12000, maximumAge: 30000/);
  assert.match(picker, /ageMs > 60000/);
});

test('active-trip GPS sharing explains permission failures and browser background limits', () => {
  assert.match(activeTrip, /location permission is denied/i);
  assert.match(activeTrip, /Backgrounding or closing this screen stops sharing/);
});

test('full-screen ride back returns Home while Edit route reopens pickup and destination', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const merchant = readFileSync(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8');
  const rider = readFileSync(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8');
  assert.match(app, /onBack=\{\(\) => setActiveSection\('home'\)\}/);
  assert.match(merchant, /function MerchantMain\(\{ profile, wallet, activeSection, resumeTripId, onOpenTrips, onBack \}: any\)/);
  assert.match(merchant, /onBack=\{onBack \|\| \(\(\) => \{\s*setRouteEditing\(true\)/);
  assert.doesNotMatch(rider, /hasSelectedRoute=\{/);
  assert.doesNotMatch(merchant, /hasSelectedRoute=\{/);
  assert.match(rider, /onBackToSelection=\{\(\) => \{ setRouteEditing\(true\); setViewMode\('new'\); setBookingSheetExpanded\(true\); \}\}/);
  assert.match(merchant, /onBackToSelection=\{\(\) => setRouteEditing\(false\)\}/);
  assert.match(picker,/mapFirst&&onBack/);
  assert.match(picker,/aria-label="Back to Home"/);
  assert.match(picker,/>Edit route<\/button>/);
  assert.doesNotMatch(picker,/Back to plan your ride/);
  for (const source of [rider, merchant]) {
    assert.match(source, /document\.documentElement\.style\.overflow = 'hidden'/);
    assert.match(source, /document\.body\.style\.overflow = 'hidden'/);
    assert.match(source, /isLoadModalOpen, isPayoutModalOpen, isTransferModalOpen/);
  }
});

test('pickup and destination use the shared Google Maps canvas with Sierra Leone place search and MatMove verified places', () => {
  assert.match(picker, /GoogleMapCanvas/);
  assert.match(picker, /onMapReady=\{handleMapReady\}/);
  assert.match(picker, /new google\.maps\.marker\.AdvancedMarkerElement/);
  assert.match(picker, /gmpDraggable: true/);
  assert.match(picker, /searchMatMovePlaces/);
  assert.match(picker, /matmovePlaces\.filter/);
  assert.match(picker, /verified\.map\(place/);
  assert.match(picker, /matMoveGeocodingProviderName/);
  assert.match(picker, /matMoveGeocodingProviderUrl/);
  assert.match(picker, /requestMatMoveRoute/);
  assert.match(picker, /route\.coordinates/);
  assert.match(picker, /route\.distanceKm/);
  assert.match(picker, /route\.durationSeconds/);
  assert.doesNotMatch(picker, /routesLibrary|computeRoutes|DirectionsService/);
  assert.match(picker, /new google\.maps\.Polyline/);
  assert.match(picker, /new google\.maps\.LatLngBounds/);
  assert.match(picker, /country_code','SL'/);
  assert.match(picker, /routeLines\.current/);
  assert.match(picker, /fitBounds\(bounds/);
  assert.match(picker, /map\.current\.panTo\(position\)/);
  assert.doesNotMatch(picker, /maplibre|MapLibre|MatMoveMap|DirectionsService/);
  assert.match(picker, /element\.innerHTML = markerSvg/);
});

  
test('one-finger map panning and pinch zoom remain enabled without the two-finger prompt', () => {
  const map = readFileSync(new URL('../src/lib/googleMapsOptions.ts', import.meta.url), 'utf8');
  assert.match(map, /gestureHandling: 'greedy'/);
  assert.match(map, /zoomControl: false/);
  assert.match(map, /disableDefaultUI: true/);
  assert.match(map, /strictBounds: true/);
});

test('pickup GPS is explicitly triggered and accepted positions update the selected pickup pin', () => {
  assert.match(picker, /disabled=\{!mapReady\|\|locating\}/);
  assert.match(picker, /onClick=\{\(\)=>\{selectTarget\('pickup'\);locate\(true\);setLocationSheetSnap\('half'\);\}\}/);
  assert.match(picker, /putPoint\('pickup', \{ coords, address: 'Current location' \}\)/);
  assert.match(picker, /const accuracyLimit = networkFallback \? 500 : 250/);
  assert.doesNotMatch(picker, /locate\(false\)/);
});


test('route preview includes a driving-time estimate and a high-contrast branded route line', () => {
  assert.match(picker, /const formatEstimatedDriveTime=/);
  assert.ok(picker.includes('Math.ceil(durationMillis/60000)'));
  assert.ok(picker.includes('setEstimatedDriveTime(formatEstimatedDriveTime(route.durationSeconds * 1000))'));
  assert.match(picker, /strokeColor: '#ffffff', strokeOpacity: 0.98, strokeWeight: 11/);
  assert.match(picker, /strokeColor: '#1599c8', strokeOpacity: 0.98, strokeWeight: 6/);
  assert.match(picker, /aria-label="Route preview summary"/);
  assert.match(picker, /routePreviewReady/);
  assert.match(picker, /estimatedDriveTime/);
  assert.ok(picker.includes('setEstimatedDriveTime(null)'));
});

test('ride planning and active-trip maps use the selected or confirmed MatMove vehicle type', () => {
  const rider = readFileSync(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8');
  const merchant = readFileSync(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8');
  const driver = readFileSync(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8');
  const routing = readFileSync(new URL('../src/lib/matmoveRouting.ts', import.meta.url), 'utf8');
  assert.ok(rider.includes('vehicleType={vehicleType}'));
  assert.ok(merchant.includes('vehicleType={vehicleType}'));
  assert.ok(rider.includes('vehicleType={activeBooking.matmove_confirmed_vehicle_type || activeBooking.driver?.vehicle_type || activeBooking.vehicle_type}'));
  assert.ok(merchant.includes('vehicleType={activeBooking.matmove_confirmed_vehicle_type || activeBooking.driver?.vehicle_type || activeBooking.vehicle_type}'));
  assert.ok(driver.includes('vehicleType={activeTrackedTrip.matmove_confirmed_vehicle_type || profile.vehicle_type || activeTrackedTrip.vehicle_type}'));
  assert.ok(picker.includes('mode: matMoveRouteModeForVehicleType(vehicleType)'));
  assert.ok(routing.includes("Bike is MatMove's motorbike/Okada service"));
});


test('Plan Your Ride typeahead shows address suggestions without Find, voice or pin controls', () => {
  assert.match(picker, /placeSearchDebounce/);
  assert.match(picker, /text\.trim\(\)\.length>=3/);
  assert.match(picker, /searchAddress\(target\)/);
  assert.match(picker, /role="listbox"/);
  assert.match(picker, /min-h-12 w-full/);
  assert.match(picker, /pr-4/);
  assert.match(picker, /Preview route/);
  assert.match(picker, /Speak \$\{target\}/);
  assert.match(picker, /aria-pressed=\{voiceTarget === target\}/);
  assert.match(picker, /startLocationVoice/);
  assert.match(picker, /locationVoiceAvailable/);
  assert.match(picker, /tap the microphone on your iPhone keyboard/i);
  assert.match(picker, /voiceCancelRef/);
  assert.doesNotMatch(picker, /Pin pickup|Pin destination|Find pickup|Find destination|Press Find to search/);
  assert.doesNotMatch(picker, /SIERRA LEONE · LIVE MAP|Pickup · Destination/);
});

test('route preview frames pickup, destination and road geometry together', () => {
  assert.match(picker, /new google\.maps\.LatLngBounds\(\)/);
  assert.match(picker, /bounds\.extend\(\{ lat: destination\.coords\[1\], lng: destination\.coords\[0\] \}\)/);
  assert.match(picker, /route\.coordinates\.forEach\(\(\[lng, lat\]\) => bounds\.extend\(\{ lat, lng \}\)\)/);
  assert.match(picker, /top: 92, right: 36, bottom: 318, left: 36/);
  assert.match(picker, /markerColour = target === 'pickup' \? '#059669' : '#dc2626'/);
  assert.match(picker, /setShowRoutePreview\(true\)/);
  assert.match(picker, /setLocationSheetSnap\('collapsed'\)/);
});
test('pickup and destination markers remain independent and visibly distinct', () => {
  assert.match(picker, /markers = useRef<Partial<Record<Target, RideMapMarker>>>/);
  assert.match(picker, /markerColour = target === 'pickup' \? '#059669' : '#dc2626'/);
  assert.match(picker, /markers\.current\[target\] = marker/);
  assert.match(picker, /markers\.current\[target\]!\.position = position/);
  assert.match(picker, /selectTarget\('pickup'\);locate\(true\)/);
  assert.match(picker, /markers\.current\[target\]!\.map = null/);
  assert.match(picker, /new google\.maps\.LatLngBounds/);
});

test('confirmed route summary keeps distance and estimated drive visible above the map', () => {
  assert.match(picker, /Drive time unavailable/);
  assert.match(picker, /estimatedDriveTime/);
  assert.match(picker, /Route ready/);
});


test('map-first ride planning supports direct pickup and drop-off pinning plus compact saved places', () => {
  assert.match(picker, /instance\.addListener\('click', \(event: google\.maps\.MapMouseEvent\) =>/);
  assert.match(picker, /selectCoordinates\(target, \[event\.latLng\.lng\(\), event\.latLng\.lat\(\)\]\)/);
  assert.match(picker, /Pickup pinned\. Choose Map beside Drop-off to place your destination/);
  assert.match(picker, /Drop-off pinned\. Drag either pin to fine-tune the route/);
  assert.match(picker, /aria-pressed=\{activeTarget===target\}/);
  assert.match(picker, /Current location/);
  assert.match(picker, /Choose on map/);
  assert.doesNotMatch(picker, /Tap map to place/);
  assert.match(picker, /aria-label="Saved places"/);
  assert.match(picker, /place\.kind==='home'\?'Home':'Work'/);
});
