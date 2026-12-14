import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read=path=>readFile(new URL(path,import.meta.url),'utf8');
const map=await read('../src/components/ActiveTripMap.tsx');
const css=await read('../src/index.css');

test('active trip map renders a distinct driver car and passenger person marker',()=>{
 assert.match(map,/makeTripMarker\(kind:'pickup'\|'destination'\|'driver'\|'customer'\)/);
 assert.match(map,/Assigned driver vehicle/);
 assert.match(map,/Passenger location/);
 assert.match(map,/new maplibre\.Marker\(\{element:makeTripMarker\(name\)/);
 assert.match(map,/el\.className=`mm-trip-marker mm-trip-marker-\$\{kind\}`/);
 assert.match(map,/driver:'<svg/);
 assert.match(map,/customer:'<svg/);
 assert.match(map,/new maplibre\.Popup/);
 assert.match(map,/new maplibre\.LngLatBounds/);
});

test('customer ETA uses the latest fresh GPS and route duration for pickup and destination estimates',()=>{
 assert.match(map,/trip\?\.locationState==='fresh'\?trip\.position:null/);
 assert.match(map,/trip\.status==='accepted'\?trip\.pickup:trip\?\.destination/);
 assert.match(map,/durationMillis/);
 assert.match(map,/distanceMeters/);
 assert.match(map,/Driver arriving in about/);
 assert.match(map,/Destination arrival in about/);
 assert.match(map,/ETA \$\{etaClock\}/);
 assert.match(map,/Waiting for the driver to share a fresh GPS location/);
 assert.match(map,/Arrival times are estimates from the latest fresh GPS location/);
 assert.match(map,/loadGoogleMaps\(import\.meta\.env\.VITE_GOOGLE_MAPS_API_KEY/);
 assert.match(map,/google\.maps\.importLibrary\('routes'\)/);
 assert.match(map,/library\.Route\.computeRoutes\(/);
 assert.match(map,/travelMode:'DRIVING'/);
 assert.match(map,/fields:\['path','distanceMeters','durationMillis','legs\.steps\.instructions'\]/);
 assert.doesNotMatch(map,/api\.mapbox\.com\/directions|VITE_MAPBOX_TOKEN|Mapbox route unavailable|DirectionsService/);
 assert.match(map,/matmove-active-route/);
 assert.match(map,/mm-place-labels/);
});

test('active trip markers remain visually distinct in light mode and respect reduced motion',async()=>{
 const markerCss=await read('../src/components/MatMoveMap.css');
 assert.match(markerCss,/\\.mm-trip-marker-driver/);
 assert.match(markerCss,/\\.mm-trip-marker-customer/);
 assert.match(markerCss,/@media \\(prefers-reduced-motion: reduce\\)/);
 assert.doesNotMatch(css,/data-matmove-theme="dark"/);
});
