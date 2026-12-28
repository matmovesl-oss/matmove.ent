import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=path=>readFile(new URL(path,import.meta.url),'utf8');
test('customer landing uses the shared geographic Sierra Leone map and authentication remains independently labelled',async()=>{
 const [landing,map,auth]=await Promise.all([read('../src/pages/LandingPage.tsx'),read('../src/components/SierraLeoneMap.tsx'),read('../src/components/AuthShell.tsx')]);
 assert.match(landing,/SierraLeoneMap/);
 assert.match(map,/mapbox:\/\/mapbox\.country-boundaries-v1/);
 assert.match(map,/requestAnimationFrame/);
 assert.match(map,/not live tracking/i);
 assert.match(auth,/animateMotion/);assert.match(auth,/FREETOWN ROUTE PREVIEW/);
});
test('customer home starts with ride intent, role-aware services and no more than three home updates',async()=>{
 const [home,posts]=await Promise.all([read('../src/components/CustomerHome.tsx'),read('../src/components/CustomerHomePosts.tsx')]);
 assert.match(home,/Plan Your Ride/);assert.match(home,/Driver radar/);assert.match(home,/My shop/);
 assert.match(home,/CustomerHomePosts/);assert.match(posts,/\.limit\(3\)/);assert.match(posts,/matmove_submit_homepage_post_enquiry/);
});
test('customer portal opens directly after authentication and preserves workspace navigation state',async()=>{
 const app=await read('../src/App.tsx');
 assert.match(app,/return <PortalContent \/>/);
 assert.match(app,/useState<PortalSection>\(\(\) =>/);
 assert.match(app,/sessionStorage\.getItem\(\`matmove:portal-section:v1:/);
 assert.match(app,/localStorage\.getItem\(\`matmove:active-booking:v1:/);
 assert.doesNotMatch(app,/CustomerPasscode|CustomerAppSecurity|onPrivacyLock|Lock app/);
});

test('homepage feed replaces the decorative route demo with admin-published moving post cards',async()=>{
 const [home,feed,ride,map]=await Promise.all([
  read('../src/components/CustomerHome.tsx'),
  read('../src/components/CustomerHomePosts.tsx'),
  read('../src/pages/RiderDashboard.tsx'),
  read('../src/components/RideLocationPicker.tsx')
 ]);
 assert.doesNotMatch(home,/CustomerHomeMap/);
 assert.match(home,/CustomerHomePosts userId=\{profile\.id\}/);
 assert.match(feed,/Happening in Sierra Leone/);
 assert.match(feed,/animateMotion/);
 assert.match(feed,/postgres_changes/);
 assert.match(feed,/starts_at\.lte/);
 assert.match(feed,/expires_at\.gt/);
 assert.match(feed,/matmove_submit_homepage_post_enquiry/);
 assert.match(ride,/bookingSheetExpanded/);
 assert.match(ride,/onPointerDown/);
 assert.match(ride,/onPointerUp/);
 assert.match(map,/GoogleMapCanvas/,'pickup and destination uses the shared Google Maps canvas');
});


test('ride booking uses a fixed full-screen map, draggable overlay panel and a fixed Back action',async()=>{
  const [picker,ride,app]=await Promise.all([
   read('../src/components/RideLocationPicker.tsx'),
   read('../src/pages/RiderDashboard.tsx'),
   read('../src/App.tsx')
  ]);
  assert.match(picker,/fixed inset-0 z-30 h-\[100dvh\]/,'map should fill the viewport');
  assert.match(picker,/absolute inset-0 z-0 w-full/,'map should stay fixed behind the ride panel');
  assert.match(picker,/fixed inset-x-0 bottom-0 z-40/,'location panel should sit at the bottom edge');
  assert.match(picker,/overflow-visible/,'location sheet should not create a nested scroll area');
  assert.doesNotMatch(picker,/overflow-y-auto overscroll-contain/,'planner content must not scroll independently');
  assert.match(picker,/aria-label="Back to Home"/,'back arrow should remain fixed and reachable');
  assert.match(picker,/>Edit route<\/button>/,'selected routes should expose a separate edit action');
  assert.doesNotMatch(picker,/Back to plan your ride|MapScrollCue|ChevronDown/);
  assert.match(picker,/target==='pickup'/,'live location belongs only to Pickup');
  assert.match(picker,/Use current location for pickup/);
  assert.match(picker,/Choose on map/);
  assert.ok(picker.indexOf('Use current location for pickup') > picker.indexOf("id={mapFirst?'mm-ride-location-sheet':undefined}"));
  assert.doesNotMatch(picker,/Tap map to place/);
  assert.match(ride,/bookingReady=\{Boolean\(pickupCoords && destinationCoords && !routeEditing\)\}/);
  assert.match(ride,/onRouteEditingChange=\{setRouteEditing\}/);
  assert.match(app,/onBack=\{\s*\(\) =>\s*setActiveSection\('home'\)\s*\}/);
});
test('ride vehicle selector and map pins use branded visual markers instead of plain text or default pins',async()=>{
 const [ride,picker]=await Promise.all([
  read('../src/pages/RiderDashboard.tsx'),
  read('../src/components/RideLocationPicker.tsx')
 ]);
 assert.match(ride,/VehicleArtwork type={v} variant="compact"/);
 assert.match(ride,/mm-ride-vehicle-choice/);
 assert.match(ride,/mm-ride-vehicle-name/);
 assert.doesNotMatch(ride,/CarFront, Bike, Truck/);
 assert.match(ride,/Choose \$\{label\}/);
 assert.match(ride,/is-selected/);
 assert.match(ride,/Who is travelling\?/);
 assert.match(picker,/markerSvg/);
 assert.match(picker,/element\.innerHTML = markerSvg/,'map pin is rendered as a branded inline SVG');
 assert.match(picker,/gmpDraggable: true/);
});

test('homepage post storage upload allowlist grants only the named admin permission',async()=>{
 const sql=await read('../supabase/migrations/20261113161043_matmove_homepage_post_storage_upload_allowlist_v1.sql');
 assert.match(sql,/as restrictive/i);
 assert.match(sql,/bucket_id = 'matmove-homepage-posts'/);
 assert.match(sql,/public\.matmove_admin_can\('notifications'\)/);
 assert.match(sql,/bucket_id = 'kyc-documents'/);
 assert.match(sql,/bucket_id = 'product_images'/);
 assert.doesNotMatch(sql,/to public/i);
});


test('customer homepage posts render complete artwork and optional USD or SLE prices',async()=>{
 const page=await read('../src/components/CustomerHomePosts.tsx');
 assert.match(page,/price_amount,price_currency/);
 assert.match(page,/postPrice\(post\.price_amount,post\.price_currency\)/);
 assert.match(page,/max-h-\[min\(72vh,620px\)\]/);
 assert.match(page,/MATMOVE_VEHICLE_ASSETS/);
 assert.match(page,/MATMOVE_VEHICLE_LABELS/);
 assert.match(page,/vehicleAsset/);
});
test('MatMove vehicle assets use the four individual transparent WebP files without logo overlays',async()=>{
 const [component,worker,home,landing,posts]=await Promise.all([
  read('../src/components/VehicleArtwork.tsx'),
  read('../public/sw.js'),
  read('../src/components/CustomerHome.tsx'),
  read('../src/pages/LandingPage.tsx'),
  read('../src/components/CustomerHomePosts.tsx')
 ]);
 for(const kind of ['car','keke','bike','van']){
  assert.ok(component.includes(`/vehicles/matmove-vehicle-${kind}.webp`));
  assert.ok(worker.includes(`/vehicles/matmove-vehicle-${kind}.webp`));
 }
 assert.match(home,/<VehicleArtwork type=\{item\.vehicleType/);
 assert.match(landing,/MATMOVE_VEHICLE_ASSETS/);
 assert.match(posts,/MATMOVE_VEHICLE_ASSETS/);
 assert.doesNotMatch([component,worker,home,landing,posts].join('\\n'),/matmove-(?:car|keke|bike|van)\.svg/);
 assert.doesNotMatch(component,/mm-vehicle-art-brand|logo\.jpg/);
 assert.match(component,/car: 'CAR', keke: 'KEKE', bike: 'BIKE', van: 'VAN'/);
});
test('saved Home and Work addresses render as bordered updateable cards',async()=>{
 const picker=await read('../src/components/RideLocationPicker.tsx');
 assert.match(picker,/Save.*kind/);
 assert.match(picker,/min-h-10 items-center gap-1\.5 rounded-full border border-slate-200 bg-white/);
 assert.match(picker,/aria-label="Saved places"/);
 assert.match(picker,/place\.kind==='home'\?'Home':'Work'/);
 assert.match(picker,/Update/);
});


test('Plan your ride is a persistent draggable glass sheet with two accessible resting positions',async()=>{
 const picker=await read('../src/components/RideLocationPicker.tsx');
 assert.match(picker,/id=\{mapFirst\?'mm-ride-location-sheet'/);
 assert.match(picker,/locationSheetSnap/);
 assert.match(picker,/locationSheetDragging/);
 assert.doesNotMatch(picker,/position:'collapsed' as const/,'dragging must never snap the planning sheet to the tiny collapsed state');
 assert.match(picker,/position:'half' as const/);
 assert.match(picker,/position:'expanded' as const/);
 assert.match(picker,/Math\.max\(half/,'the planning sheet must stay at least half-height while being dragged');
 assert.match(picker,/if \(layout === 'map-first'\) \{\s*setEditingRoute\(false\);\s*setLocationSheetSnap\('half'\);\s*onRouteEditingChange\?\.\(false\);\s*\} else \{\s*setEditingRoute\(true\);\s*setLocationSheetSnap\('collapsed'\);/,'only the map-first flow stays at an accessible height; the separate inline picker keeps its existing compact preview state');
 assert.doesNotMatch(picker,/Show address fields|Place your .* on the map/,'the separate prompt and button are removed');
 assert.match(picker,/fixed inset-x-0 bottom-0 z-40/);
 assert.match(picker,/height:locationSheetDragging/);
 assert.match(picker,/height 260ms cubic-bezier\(\.22,1,\.36,1\)/);
 assert.match(picker,/Plan your ride/);
 assert.doesNotMatch(picker,/Pickup · Destination/);
 assert.match(picker,/Where to\?/);
});
test('booking and active trip maps use the shared Google Maps canvas with pinch gestures and no zoom controls',async()=>{
 const [picker,active,mapOptions,canvas]=await Promise.all([
  read('../src/components/RideLocationPicker.tsx'),
  read('../src/components/ActiveTripMap.tsx'),
  read('../src/lib/googleMapsOptions.ts'),
  read('../src/components/GoogleMapCanvas.tsx')
 ]);
 assert.match(picker,/GoogleMapCanvas/);
 assert.match(picker,/new google\.maps\.marker\.AdvancedMarkerElement/);
 assert.match(picker,/gmpDraggable: true/);
 assert.match(active,/GoogleMapCanvas/);
 assert.match(active,/new google\.maps\.marker\.AdvancedMarkerElement/);
 assert.match(active,/requestMatMoveRoute/);
 assert.doesNotMatch(active,/DirectionsRenderer|google\.maps\.importLibrary\('routes'\)|computeRoutes/);
 assert.match(mapOptions,/gestureHandling: 'greedy'/);
 assert.match(mapOptions,/zoomControl: false/);
 assert.match(mapOptions,/disableDefaultUI: true/);
 assert.match(mapOptions,/strictBounds: true/);
 assert.match(canvas,/data-map-provider="google"/);
 assert.match(canvas,/data-map-country="SL"/);
});
test('ride booking sheet height tracks the drag handle and snaps smoothly on release',async()=>{
 const page=await read('../src/pages/RiderDashboard.tsx');
 assert.match(page,/const \[bookingSheetDragging,\s*setBookingSheetDragging\]\s*=\s*useState\(false\)/);
 assert.match(page,/bookingSheetSnap, setBookingSheetSnap/);
 assert.match(page,/data-snap-state=\{bookingSheetSnap\}/);
 assert.match(page,/bookingSheetSnap==='half'/);
 assert.match(page,/snaps\.sort\(\(a,b\)=>Math\.abs\(a\.height-height\)-Math\.abs\(b\.height-height\)\)/);
 assert.match(page,/setBookingSheetSnap\(value=>value==='collapsed'\?'half':value==='half'\?'expanded':'collapsed'\)/);
 assert.ok(page.includes("calc('+sheetDragStartHeight.current+'px - '+bookingSheetDragDelta+'px)"));
 assert.match(page,/height 260ms cubic-bezier\(\.22,1,\.36,1\)/);
 assert.ok(page.includes("position:'collapsed' as const"));
 assert.ok(page.includes("position:'half' as const"));
 assert.ok(page.includes("position:'expanded' as const"));
 assert.doesNotMatch(page,/transform:bookingSheetDragDelta/);
});
test('driver home offers driver work only; vehicle rental remains a customer booking service',async()=>{
 const home=await read('../src/components/CustomerHome.tsx');
 const driver=home.slice(home.indexOf('const driverServices=['),home.indexOf('const merchantServices=['));
 const customer=home.slice(home.indexOf('const customerServices=['),home.indexOf('const driverServices=['));
 assert.doesNotMatch(driver,/Vehicle rental|rental/i);
 assert.match(customer,/label:'Rental'/);
 assert.match(home,/driver\?driverServices/);
});
test('login and customer role onboarding use the shared unbranded vehicle asset map',async()=>{
 const [shell,onboarding,artwork]=await Promise.all([
  read('../src/components/AuthShell.tsx'),
  read('../src/pages/OnboardingPages.tsx'),
  read('../src/components/VehicleArtwork.tsx')
 ]);
 assert.match(shell,/VehicleArtwork type="car"/);
 assert.match(shell,/VehicleArtwork type="bike"/);
 assert.match(onboarding,/MATMOVE_VEHICLE_ASSETS\.car/);
 assert.match(onboarding,/MATMOVE_VEHICLE_ASSETS\.bike/);
 assert.match(artwork,/MATMOVE_VEHICLE_LABELS/);
 assert.doesNotMatch([shell,onboarding,artwork].join('\\n'),/matmove-(?:car|keke|bike|van)\\.svg/);
 assert.doesNotMatch(artwork,/mm-vehicle-art-brand|logo\\.jpg|labels\\[type\\]/);
});


test('large customer workspaces are lazy-loaded behind a glass loading state',async()=>{
 const app=await read('../src/App.tsx');
 assert.match(app,/lazy\(\(\)\s*=>\s*import\('@\/pages\/RiderDashboard'\)/);
 assert.match(app,/lazy\(\(\)\s*=>\s*import\('@\/pages\/DriverDashboard'\)/);
 assert.match(app,/lazy\(\(\)\s*=>\s*import\('@\/pages\/MerchantDashboard'\)/);
 assert.match(app,/lazy\(\(\)\s*=>\s*import\('@\/components\/ActivityAnalytics'\)/);
 assert.match(app,/lazy\(\(\)\s*=>\s*import\('@\/components\/MerchantAnalytics'\)/);
 assert.match(app,/<Suspense fallback=\{<CustomerWorkspaceLoading \/>\}>/);
 assert.doesNotMatch(app,/ArcadeGames|viewingGames|Games — Spin & Win/);
 assert.match(app,/function CustomerWorkspaceLoading/);
 assert.doesNotMatch(app,/import\s*\{\s*RiderDashboard\s*\}\s*from\s*'@\/pages\/RiderDashboard'/);
 assert.doesNotMatch(app,/import\s*\{\s*DriverDashboard\s*\}\s*from\s*'@\/pages\/DriverDashboard'/);
 assert.doesNotMatch(app,/import\s*\{\s*MerchantDashboard\s*\}\s*from\s*'@\/pages\/MerchantDashboard'/);
});


test('all customer roles can open Trips from Services without adding a fifth navigation tab',async()=>{
 const [portal,app]=await Promise.all([read('../src/components/PortalHome.tsx','utf8'),read('../src/App.tsx','utf8')]);
 const core=portal.slice(portal.indexOf('const coreServices'),portal.indexOf('const extraServices'));
 assert.match(portal,/const myTripsService = \{/);
 assert.equal((core.match(/myTripsService/g)||[]).length,3,'Rider, Driver and Merchant Services must each expose My trips');
 assert.match(core,/role === 'driver'[\s\S]*?myTripsService/);
 assert.match(core,/role === 'merchant'[\s\S]*?myTripsService/);
 assert.match(core,/myTripsService[\s\S]*?Wallet & payments/);
 assert.match(app,/activeSection === 'trips' \? \(role === 'driver' \? 'trips' : 'services'\)/,'Rider and Merchant Trips should keep Services selected in the four-tab dock');
 assert.match(app,/const tabs = \[\s*first,\s*second,\s*\{ id: 'services'/,'Keep the existing four-tab navigation');
});

test('services directory is lazy-loaded while customer Games stay out of the app bundle',async()=>{
 const app=await read('../src/App.tsx','utf8');
 const portal=await read('../src/components/PortalHome.tsx','utf8');
 assert.match(app,/const PortalHome = lazy\(\(\)\s*=>\s*import\('@\/components\/PortalHome'\)\)/);
 assert.doesNotMatch(app,/import PortalHome from '@\/components\/PortalHome'/);
 assert.match(app,/<Suspense fallback=\{<CustomerWorkspaceLoading \/>\}>/);
 assert.doesNotMatch(app,/ArcadeGames|viewingGames|Games — Spin & Win/);
 assert.doesNotMatch(portal,/ArcadeGames|selectedGame|gamesEnabled|customer_feature_status|Games & entertainment|servicePage === 'games'/);
});

test('Package quick access opens the existing delivery request directly',async()=>{
 const [home,app,ride]=await Promise.all([
  read('../src/components/CustomerHome.tsx'),
  read('../src/App.tsx'),
  read('../src/pages/RiderDashboard.tsx')
 ]);
 assert.match(home,/item\.label==='Package'\?'delivery':'services'/,'Package must not route through the general services hub');
 assert.match(app,/profile\.role==='rider'\?\['shop','delivery'\]/,'Delivery intent must be valid and restorable only for Rider accounts');
 assert.match(app,/activeSection=\{activeSection === 'ride' \? 'home' : activeSection\}/,'App must pass Delivery intent to the Rider dashboard');
 assert.match(app,/activeSection === 'ride' \|\| activeSection === 'delivery' \? \(role === 'driver' \? 'home' : 'ride'\)/,'Drivers stay on Home while Rider and Merchant ride intent stays selected');
 assert.match(app,/activeSection === 'ride' \|\| activeSection === 'delivery' \? 'home' : 'services'/,'Delivery back action should return to Home');
 assert.match(ride,/const deliveryIntent = props\.activeSection === 'delivery'/);
 assert.match(ride,/initialServiceType=\{deliveryIntent \? 'delivery' : undefined\}/);
 assert.match(ride,/initialRideService = initialServiceType \|\| \(requestedVehicleType === 'van' \? 'delivery' : 'ride'\)/);
 assert.match(ride,/setServiceType\(initialRideService\)/);
 assert.match(ride,/serviceType === 'delivery'/,'The existing delivery form should render in Delivery mode');
});


test('merchant home makes passenger rides a first-class action without hiding shop and business tools',async()=>{
 const home=await read('../src/components/CustomerHome.tsx');
 const app=await read('../src/App.tsx');
 const merchant=home.slice(home.indexOf('const merchantServices=['),home.indexOf('export default function CustomerHome'));
 assert.match(merchant,/label:'Ride'/);
 assert.match(merchant,/label:'My shop'/);
 assert.match(merchant,/label:'Explore businesses'/);
 assert.match(home,/Plan Your Ride/);
 assert.match(home,/Manage your business/);
 assert.match(home,/onClick=\{openRide\}/);
 assert.match(home,/item\.label==='Ride'\?'ride'/);
 assert.match(app,/role === 'merchant'/);
});

test('MatMove public landing uses green, sky blue and white and lets each national route animation complete',async()=>{
 const [landing,map,styles]=await Promise.all([read('../src/pages/LandingPage.tsx'),read('../src/components/SierraLeoneMap.tsx'),read('../src/index.css')]);
 assert.match(landing,/30000/);
 assert.match(landing,/#0f9f75/);
 assert.match(landing,/#1599c8|#58bce9/);
 assert.match(map,/mapbox:\/\/styles\/mapbox\/light-v11/);
 assert.match(map,/Bo → Kenema|BO → KENEMA/);
 const routePresets=map.slice(map.indexOf('export const SIERRA_LEONE_ROUTE_PRESETS'),map.indexOf('const vehicleImages'));
 assert.equal((routePresets.match(/vehicle: 'car'/g)||[]).length,5,'All five animated national showcase routes should use a car marker.');
 assert.match(styles,/MatMove public landing refresh: green, sky blue and white brand system/);
});

test('driver dispatch monitoring remains mounted off the radar screen and alerts the driver from Home or other sections',async()=>{
 const [app,driver]=await Promise.all([read('../src/App.tsx'),read('../src/pages/DriverDashboard.tsx')]);
 assert.match(app,/role === 'driver' && \(/);
 assert.match(app,/isWorkspaceVisible=\{activeSection === 'home' \|\| activeSection === 'ride' \|\| activeSection === 'wallet'\}/);
 assert.match(app,/onOpenRequests=\{\(\) => setActiveSection\('home'\)\}/);
 assert.match(driver,/const pendingDispatchRequests=activeRequests\.filter/);
 assert.match(driver,/New ride request/);
 assert.match(driver,/View requests/);
 assert.match(driver,/if \(!isWorkspaceVisible\) return requestAlert/);
 assert.doesNotMatch(driver,/if \(activeSection !== 'home'\) \{ setRequestsLoading/);
 assert.match(driver,/\}, \[isOnline, profile\?\.id, requestsRetry\]\)/);
});

test('customer Home is a compact horizontal swipe dashboard with role-aware slides',async()=>{
 const home=await read('../src/components/CustomerHome.tsx');
 const css=await read('../src/index.css');
 assert.match(home,/mm-home-slides/);
 assert.match(home,/mm-home-overview/);
 assert.match(home,/mm-home-feed/);
 assert.match(home,/mm-home-services/);
 assert.match(home,/mm-home-tools/);
 assert.match(css,/\.mm-home-slides[\s\S]*scroll-snap-type:x mandatory/);
 assert.match(css,/overflow-x:auto; overflow-y:hidden/);
 assert.match(home,/merchantServices/);
 assert.match(home,/CustomerHomePosts userId=\{profile\.id\}/);
});


test('Home dashboard keeps slide progress beside the swipe hint across all four panels',async()=>{
 const [home,css]=await Promise.all([read('../src/components/CustomerHome.tsx'),read('../src/index.css')]);
 assert.match(home,/Swipe or tap to explore/);
 assert.match(home,/className="mm-home-topbar"/);
 assert.match(home,/mm-home-pagination/);
 assert.ok(home.indexOf('mm-home-topbar') < home.indexOf('ref={slideTrackRef}'),'progress controls sit above the horizontally swiped slides');
 assert.ok(!home.slice(home.indexOf('mm-home-ride-panel'),home.indexOf('data-slide-index="1"')).includes('mm-home-pagination'),'progress controls are no longer attached to the Ride card');
 assert.equal((home.match(/mm-home-swipe-hint/g)||[]).length,1,'one hint instance is shared above the Home slide track');
 assert.ok(home.includes("scrollTo({left:next*track.clientWidth,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})"));
 assert.match(home,/aria-label="Home dashboard panels"/);
 assert.match(css,/mm-home-panel-enter/);
 assert.match(css,/mm-home-pagination-dots/);
});

test('rider and merchant Home opens a full-screen vehicle picker from the plus launcher',async()=>{
 const [home,css]=await Promise.all([read('../src/components/CustomerHome.tsx'),read('../src/index.css')]);
 for(const key of ["key:'car'","key:'bike'","key:'keke'","key:'van'"]) assert.ok(home.includes(key));
 assert.match(home,/mm-home-vehicle-launcher/);
 assert.match(home,/onClick=\{\(\)=>setVehiclePickerOpen\(true\)\}/);
 assert.match(home,/createPortal\(/);
 assert.match(home,/role="dialog" aria-modal="true"/);
 assert.match(home,/mm-home-vehicle-picker-grid/);
 assert.match(home,/VehicleArtwork type=\{vehicle\.key\} variant="hero"/);
 assert.match(home,/setActiveVehicle\(index\);setVehiclePickerOpen\(false\)/);
 assert.match(home,/aria-label="Close vehicle selector"/);
 assert.match(home,/Plus size=\{19\}/);
 assert.match(home,/mm-home-plan-ride/);
 assert.match(home,/Plan Your Ride/);
 assert.match(home,/bookVehicle\(selectedVehicle\.key\)/);
 assert.match(home,/sessionStorage\.setItem\('matmove:requested-vehicle-type',vehicle\)/);
 assert.match(home,/onNavigate\(merchant \? 'ride' : vehicle==='van' \? 'delivery' : 'ride'\)/);
 assert.doesNotMatch(home,/Business space/);
 assert.match(css,/\.mm-home-vehicle-launcher/);
 assert.match(css,/\.mm-home-vehicle-picker-grid/);
 assert.match(css,/object-fit:contain/);
});

test('Trips screens render cached snapshots and refresh without a loading skeleton',async()=>{
 const [trips,driver,merchant,rider]=await Promise.all([
  read('../src/components/TripHistory.tsx'),
  read('../src/pages/DriverDashboard.tsx'),
  read('../src/pages/MerchantDashboard.tsx'),
  read('../src/pages/RiderDashboard.tsx')
 ]);
 assert.match(trips,/tripHistoryCache/);
 assert.match(trips,/tripHistoryCache\.set/);
 assert.match(trips,/tripHistoryCacheKey\(userId,role,tripView\)/);
 assert.doesNotMatch(trips,/Checking your latest trips|Checking your complete trip history|animate-spin/);
 assert.match(trips,/postgres_changes/);
 assert.match(trips,/setInterval\(\(\) => \{ if\(document\.visibilityState!=='hidden'\)void refresh\(\); \}, 15000\)/);
 assert.doesNotMatch(trips,/SkeletonList|Loader2/);
 assert.match(driver,/function DriverTrips[\s\S]*TripHistory userId=\{profile\.id\} role="driver"/);
 assert.match(merchant,/function MerchantTrips[\s\S]*TripHistory userId=\{profile\.id\} role="merchant"/);
 assert.match(rider,/function RiderTrips[\s\S]*TripHistory userId=\{profile\.id\} role="rider"/);
});

test('driver online status stays on Driver Home and heartbeat remains active',async()=>{
 const driver=await read('../src/pages/DriverDashboard.tsx');
 assert.match(driver,/title=\{isOnline \? 'MatMove is receiving your verified availability and GPS heartbeat\.'/);
 assert.match(driver,/isOnline \? 'ONLINE' : 'OFFLINE'/);
 assert.match(driver,/activeSection === 'home' && rideNotice/);
 assert.match(driver,/publishPresence\('heartbeat'/);
 assert.match(driver,/navigator\.geolocation\.watchPosition/);
});

test('public landing preserves the seven horizontal slide deck, responsive vehicle selection and slide progress controls',async()=>{
 const [landing,css]=await Promise.all([read('../src/pages/LandingPage.tsx'),read('../src/index.css')]);
 for(const key of ["key:'keke'","key:'bike'","key:'car'","key:'van'"]) assert.ok(landing.includes(key));
 assert.match(landing,/mm-landing-slides/);
 assert.match(landing,/aria-roledescription="carousel"/);
 assert.equal((landing.match(/className="mm-landing-slide mm-landing-slide-/g)||[]).length,7);
 assert.match(landing,/mm-landing-slide-controls/);
 assert.match(landing,/mm-landing-slide-dots/);
 assert.match(landing,/Previous slide/);
 assert.match(landing,/Next slide/);
 assert.match(landing,/mm-vehicle-choice-tabs/);
 assert.match(landing,/selectedVehicle\.src/);
 assert.match(landing,/openVehicleBooking\(selectedVehicle\.key\)/);
 assert.match(landing,/mm-landing-popular-routes/);
 assert.doesNotMatch(landing,/mm-landing-content/);
 assert.match(css,/\.mm-landing-slides[\s\S]*scroll-snap-type:x mandatory/);
 assert.match(css,/mm-landing-slide-controls/);
 assert.match(css,/mm-landing-slide-dots/);
 assert.match(css,/mm-vehicle-road-motion/);
 assert.match(css,/prefers-reduced-motion:reduce/);
});

test('vehicle booking selection survives sign-in and uses the role-safe Ride handoff',async()=>{
 const [auth,app,authPages,rider,merchant]=await Promise.all([
  read('../src/context/AuthContext.tsx'),read('../src/App.tsx'),read('../src/pages/AuthPages.tsx'),
  read('../src/pages/RiderDashboard.tsx'),read('../src/pages/MerchantDashboard.tsx')
 ]);
 assert.match(auth,/postAuthDestination/);
 assert.match(auth,/requestedRide \? customerRideDestination\(current\) : customerPath\(current\)/);
 assert.match(authPages,/signup\?next=ride/);
 assert.match(app,/get\('section'\) as PortalSection/);
 assert.match(app,/params\.delete\('section'\)/);
 assert.match(rider,/matmove:requested-vehicle-type/);
 assert.match(merchant,/matmove:requested-vehicle-type/);
 assert.match(rider,/requestedVehicleType === 'van' \? 'delivery' : 'ride'/);
 assert.match(merchant,/requestedVehicleType === 'van' \? 'delivery' : 'ride'/);
});

test('shop product tiles and full product details expose secure direct WhatsApp chat without replacing cart or checkout',async()=>{
 const shop=await read('../src/pages/RiderDashboard.tsx');
 assert.match(shop,/function productWhatsAppUrl\(product: RiderProduct\)/);
 assert.match(shop,/product\?\.whatsapp_number/);
 assert.match(shop,/replace\(\/\[\^0-9\]\/g, ''\)/);
 assert.match(shop,/https:\/\/wa\.me\//);
 assert.match(shop,/target="_blank" rel="noopener noreferrer"/);
 assert.match(shop,/Chat with the merchant about/);
 assert.match(shop,/handleAddToCart\(product\)/);
 assert.match(shop,/catalogCheckoutAllowed\(product\)/);
 assert.match(shop,/productWhatsAppUrl\(selectedProduct\)/);
  assert.match(shop,/Already added/);
  assert.match(shop,/Your Cart/);
});


test('MatMove customer layout is responsive across compact phones, tablets, laptops and wide desktop screens',async()=>{
 const [html,manifest,css,home,landing,shop]=await Promise.all([
  read('../index.html'),read('../public/manifest.webmanifest'),read('../src/index.css'),read('../src/components/CustomerHome.tsx'),
  read('../src/pages/LandingPage.tsx'),read('../src/pages/RiderDashboard.tsx')
 ]);
 assert.match(html,/name="viewport" content="width=device-width, initial-scale=1\.0, viewport-fit=cover"/,'iOS must render edge-to-edge while respecting its safe areas');
 const pwa=JSON.parse(manifest);
 assert.equal(pwa.display,'standalone');
 assert.equal(pwa.orientation,'any');
 assert.match(html,/name="theme-color" content="#0f9f75"/);
 assert.equal(pwa.theme_color,'#0f9f75');
 assert.match(css,/min-width:320px/,'the layout must support narrow 320px phones without forcing a desktop canvas');
 assert.match(css,/@media \(min-width:641px\) and \(max-width:920px\)/,'tablet portrait and compact notebook layouts must have their own composition');
 assert.match(css,/@supports not \(height:100dvh\)/,'older Safari and WebViews must have a stable viewport-unit fallback');
 assert.match(css,/@media \(max-width:640px\)/,'phone layout must use a dedicated compact breakpoint');
 assert.match(css,/@media \(max-width:380px\)/,'small phones need an additional narrow-width pass');
 assert.match(css,/@media \(orientation:landscape\) and \(max-height:620px\)/,'short landscape viewports must reflow instead of clipping');
 assert.match(css,/\.mm-home-carousel\s*\{[\s\S]*?height:auto !important;[\s\S]*?overflow:visible !important;/,'Home panels must be able to grow vertically on short landscape devices');
 assert.match(css,/\.mm-home-slide\s*\{[\s\S]*?height:auto !important;[\s\S]*?overflow:visible !important;/,'Home content must remain scrollable rather than hidden on short displays');
 assert.match(css,/env\(safe-area-inset-top/);
 assert.match(css,/env\(safe-area-inset-bottom/);
 assert.match(css,/env\(safe-area-inset-left/);
 assert.match(css,/@media \(hover:none\) and \(pointer:coarse\)/,'touch-first devices need larger tap targets');
 assert.match(css,/\.mm-wallet-dot\s*\{[\s\S]*?width:32px;[\s\S]*?height:32px;/,'wallet pagination has a usable touch target while keeping a small visual indicator');
 assert.match(css,/\.mm-wallet-dot\.is-active::before[\s\S]*?width:23px/,'active wallet selection is visibly indicated');
 assert.match(css,/\.mm-vehicle-scene\s*\{[\s\S]*?grid-template-columns:minmax\(0,1fr\) !important;/,'tablet scenes must stack the copy and artwork cleanly');
 assert.match(css,/\.mm-shop-card-actions \{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/,'shop contact actions must fit narrow phone cards');
 assert.match(home,/mm-home-vehicle-launcher/);
 assert.match(home,/mm-home-plan-ride/);
 assert.match(landing,/mm-landing-slides/);
 assert.match(landing,/mm-landing-slide-controls/);
 assert.match(shop,/mm-shop-card-actions/);
});


test('Set 3 Home and ride-planner visual polish keeps ride actions clear and high contrast', async () => {
 const [home,ride,css] = await Promise.all([
  read('../src/components/CustomerHome.tsx'),
  read('../src/components/RideLocationPicker.tsx'),
  read('../src/index.css')
 ]);
 assert.match(home,/Move smarter\. Live better\./);
 assert.match(home,/Plan Your Ride/);
 assert.match(home,/text-sky-50/);
 assert.match(home,/text-sm text-slate-600/);
 assert.match(home,/mm-home-vehicle-launcher/);
 assert.match(home,/mm-home-plan-ride/);
 assert.match(ride,/Plan your ride/);
 assert.match(ride,/min-h-\[52px\]/);
 assert.match(ride,/placeholder:text-slate-400/);
 assert.match(ride,/focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100/);
 assert.match(ride,/role="listbox"/);
 assert.match(ride,/placeSearchDebounce/);
 assert.match(ride,/min-h-14/);
 assert.doesNotMatch(ride,/Speak pickup|Speak destination|Pin pickup|Pin destination|Find pickup|Find destination/);
 assert.match(ride,/bg-gradient-to-r from-emerald-600 to-sky-600/);
 assert.match(ride,/role="status"/);
 const set3 = css.slice(css.lastIndexOf('/* MatMove Set 3 —'));
 assert.match(set3,/\.mm-home-hero-primary/);
 assert.match(set3,/\.mm-home-vehicle-options button/);
 assert.match(set3,/font-size: 11px !important/);
 assert.match(set3,/\.mm-home-service-grid > button > span:nth-child\(3\)/);
 assert.match(set3,/\.mm-ride-location-sheet label > input::placeholder/);
 assert.match(set3,/\.mm-ride-location-sheet button:not\(:disabled\):active/);
 assert.match(set3,/\.mm-ride-location-sheet \[role="status"\]/);
 assert.match(set3,/\.mm-ride-location-sheet \[role="alert"\]/);
 assert.match(set3,/prefers-reduced-motion: reduce/);
});

test('customer home reserves space for the fixed bottom dock so the slide content is not covered',async()=>{
 const [home,css]=await Promise.all([read('../src/components/CustomerHome.tsx'),read('../src/index.css')]);
 assert.match(home,/mm-home-carousel/);
 assert.match(css,/\.portal-shell \.mm-home-carousel\s*\{\s*height: calc\(100dvh - 172px\)/);
 assert.match(css,/padding-bottom: calc\(6rem \+ env\(safe-area-inset-bottom, 0px\)\)/);
});


test('Trip receipts use natural scrolling with one clear download instruction and refresh silently', async () => {
 const trip=await read('../src/components/TripHistory.tsx');
 assert.match(trip,/Scroll down to download your receipt/);
 assert.match(trip,/Download \/ Share full receipt PDF/);
 assert.doesNotMatch(trip,/scrollToReceiptDetails|ChevronDown|receiptDetailsRef/);
 assert.doesNotMatch(trip,/Checking your latest trips|Checking your complete trip history|animate-spin/);
 assert.ok(trip.includes('? null : filteredTrips.length===0'));
});

test('rider and merchant Wallets open a dedicated read-only cash payment review page', async () => {
 const [review,rider,merchant]=await Promise.all([
  read('../src/components/CashPaymentReview.tsx'),
  read('../src/pages/RiderDashboard.tsx'),
  read('../src/pages/MerchantDashboard.tsx')
 ]);
 assert.match(review,/\.eq\('rider_id', userId\)/);
 assert.match(review,/\.eq\('payment_method', 'cash'\)/);
 assert.match(review,/\.eq\('status', 'cash_review_required'\)/);
 assert.match(review,/attachTripContacts/);
 assert.match(review,/Do not send another payment/);
 assert.doesNotMatch(review,/updateRide|cash_confirm|cash_reserve/);
 assert.match(rider,/CashPaymentReview userId=\{profile\.id\} role="rider"/);
 assert.match(merchant,/CashPaymentReview userId=\{profile\.id\} role="merchant"/);
 assert.match(rider,/setCashReviewOpen\(true\)/);
 assert.match(merchant,/setCashReviewOpen\(true\)/);
});

test('rider and merchant Home include a compact weather tile without touching ride location selection', async () => {
 const [home,weather,api,walletApi]=await Promise.all([
  read('../src/components/CustomerHome.tsx'),
  read('../src/components/WeatherHomeMini.tsx'),
  read('../server/weather.js'),
  read('../api/get-live-wallet.js')
 ]);
 assert.match(home,/WeatherHomeMini/);
 assert.match(home,/{!driver && <WeatherHomeMini\/>}/);
 assert.match(weather,/Freetown/);
 assert.match(weather,/navigator\.geolocation\.getCurrentPosition/);
 assert.match(weather,/matmove:weather-location:v1/);
 assert.match(weather,/\/api\/get-live-wallet\?action=weather_public/);
 assert.match(weather,/Next hours/);
 assert.match(weather,/OpenWeather/);
 assert.match(api,/OPENWEATHER_API_KEY/);
 assert.match(api,/currentUrl =/);
 assert.match(api,/timeline\/1h/);
 assert.match(api,/s-maxage=\$\{FRESH_SECONDS\}/);
 assert.match(walletApi,/action === 'weather_public'/);
 assert.doesNotMatch(weather,/RideLocationPicker|setPickup|setDestination/);
});


test('rider Home uses a compact responsive layout with contained labels and smaller selection chips',async()=>{
 const [home,css]=await Promise.all([read('../src/components/CustomerHome.tsx'),read('../src/index.css')]);
 assert.match(home,/mm-home-rider/,'Rider receives its own responsive layout scope');
 assert.match(css,/\.mm-home-rider \.mm-home-overview \.mm-glass-hero h2/);
 assert.match(css,/\.mm-home-rider \.mm-home-overview \.mm-home-ride-panel/);
 assert.match(css,/\.mm-home-rider \.mm-home-vehicle-launcher/);
 assert.match(css,/\.mm-home-rider \.mm-home-service-grid > button/);
 assert.match(css,/overflow-wrap:anywhere/,'long labels must wrap inside their cards instead of touching the screen edge');
});
