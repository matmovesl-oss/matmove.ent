import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const picker = readFileSync(new URL('../src/components/RideLocationPicker.tsx', import.meta.url), 'utf8');
const activeTrip = readFileSync(new URL('../src/components/ActiveTripMap.tsx', import.meta.url), 'utf8');

test('pickup GPS lookup reports automatic attempts and permission failures', () => {
  assert.match(picker, /Checking your phone GPS for the pickup location/);
  assert.match(picker, /MatMove does not have location permission/);
  assert.match(picker, /tap Use live location/);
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

test('ride page back returns Home while map back reopens pickup and destination', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const merchant = readFileSync(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8');
  const rider = readFileSync(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8');
  assert.match(app, /onBack=\{\(\) => setActiveSection\('home'\)\}/);
  assert.match(merchant, /function MerchantMain\(\{ profile, wallet, activeSection, resumeTripId, onOpenTrips, onBack \}: any\)/);
  assert.match(merchant, /onBack=\{onBack \|\| \(\(\) => \{\s*setRouteEditing\(true\)/);
  assert.match(rider, /hasSelectedRoute=\{Boolean\(pickupCoords && destinationCoords\)\}/);
  assert.match(merchant, /hasSelectedRoute=\{Boolean\(pickupCoords && destinationCoords\)\}/);
  assert.match(rider, /onBackToSelection=\{\(\) => \{ setRouteEditing\(true\); setViewMode\('new'\); setBookingSheetExpanded\(true\); \}\}/);
  assert.match(merchant, /onBackToSelection=\{\(\) => setRouteEditing\(false\)\}/);
  assert.match(picker,/mapFirst&&bookingReady&&!editingRoute&&hasSelectedRoute&&onBackToSelection/);
  assert.match(picker,/aria-label="Back to plan your ride"/);
  assert.doesNotMatch(picker,/Back to Home|Back to pickup and destination/);
  for (const source of [rider, merchant]) {
    assert.match(source, /document\.documentElement\.style\.overflow = 'hidden'/);
    assert.match(source, /document\.body\.style\.overflow = 'hidden'/);
    assert.match(source, /isLoadModalOpen, isPayoutModalOpen, isTransferModalOpen/);
  }
});

test('pickup and destination use the MatMove MapLibre renderer while Google remains the places and routing service', () => {
  assert.match(picker, /MatMoveMap/);
  assert.match(picker, /onMapReady=\{handleMapReady\}/);
  assert.match(picker, /new maplibre\.Marker/);
  assert.match(picker, /draggable: true/);
  assert.match(picker, /new google\.maps\.Geocoder/);
  assert.match(picker, /google\.maps\.importLibrary\('routes'\)/);
  assert.match(picker, /library\.Route\.computeRoutes\(/);
  assert.match(picker, /routingPreference: 'TRAFFIC_UNAWARE'/);
  assert.match(picker, /fields: \['path', 'distanceMeters', 'durationMillis'\]/);
  assert.match(picker, /route\.path/);
  assert.match(picker, /distanceMeters/);
  assert.doesNotMatch(picker, /DirectionsService/);
  assert.doesNotMatch(picker, /new google\.maps\.DirectionsService/);
  assert.match(picker, /routesLibrary\.current = null/);
  assert.match(picker, /googleViewportBounds/);
  assert.match(picker, /mm-ride-preview-route/);
  assert.match(picker, /mm-place-labels/);
  assert.match(picker, /fitBounds\(bounds/);
  assert.match(picker, /map\.current\?\.easeTo\(\{ center: \[position\.lng, position\.lat\]/);
  assert.match(picker, /new maplibre\.Marker/);
  assert.match(picker, /draggable: true/);
  assert.match(picker, /element\.innerHTML = markerSvg/);
  assert.doesNotMatch(picker, /new google\.maps\.Map/);
  assert.doesNotMatch(picker, /new google\.maps\.Marker/);
  assert.doesNotMatch(picker, /google\.maps\.DirectionsRenderer/);
});

  
test('one-finger map panning and pinch zoom remain enabled without the two-finger prompt', () => {
  const map = readFileSync(new URL('../src/components/MatMoveMap.tsx', import.meta.url), 'utf8');
  assert.match(map, /dragPan: true/);
  assert.match(map, /touchZoomRotate: true/);
  assert.match(map, /cooperativeGestures: false/);
});

test('pickup GPS is available as soon as the MatMove map is ready, independent of Google Places loading', () => {
  assert.match(picker, /const \[mapReady, setMapReady\] = useState\(false\)/);
  assert.match(picker, /mapCanvasReady\.current = true;\s*setMapReady\(true\)/);
  assert.match(picker, /if \(!mapReady \|\| !map\.current \|\| !mapLibreModule\.current\) return/);
  assert.match(picker, /\}, \[mapReady\]\)/);
  assert.match(picker, /disabled=\{!mapReady \|\| locating\}/);
  assert.match(picker, /setMapReady\(false\);\s*setLocating\(false\)/);
  assert.match(picker, /position => acceptPosition\(position\)/);
  assert.match(picker, /const accuracyLimit = networkFallback \? 500 : 250/);
});


test('route preview includes a driving-time estimate and a high-contrast branded route line', () => {
  assert.match(picker, /const formatEstimatedDriveTime=/);
  assert.match(picker, /Math\\.ceil\\(durationMillis\\/60000\\)/);
  assert.match(picker, /setEstimatedDriveTime\\(formatEstimatedDriveTime\\(route\\.durationMillis\\)\\)/);
  assert.match(picker, /ROUTE_CASING_LAYER_ID/);
  assert.match(picker, /line-color': '#ffffff', 'line-width': 11/);
  assert.match(picker, /line-color': '#1599c8', 'line-width': 6/);
  assert.match(picker, /aria-label="Route preview summary"/);
  assert.match(picker, /Estimated drive/);
  assert.match(picker, /Time is a base driving estimate/);
  assert.match(picker, /setEstimatedDriveTime\\(null\\)/);
});

test('confirmed route summary keeps distance and estimated drive visible above the map', () => {
  assert.match(picker, /Drive time unavailable/);
  assert.match(picker, /estimatedDriveTime/);
  assert.match(picker, /Route ready/);
});
