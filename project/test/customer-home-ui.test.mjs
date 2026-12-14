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
 assert.match(map,/MatMoveMap/,'pickup and destination uses the shared MatMove renderer');
});


test('ride booking uses an inline responsive map and lets the customer page scroll naturally',async()=>{
 const [picker,ride,app]=await Promise.all([
  read('../src/components/RideLocationPicker.tsx'),
  read('../src/pages/RiderDashboard.tsx'),
  read('../src/App.tsx')
 ]);
 assert.match(picker,/relative z-10 w-full min-w-0 bg-\[#e9eef1\]/,'map section should be inline and full width');
 assert.match(picker,/h-\[min\(56dvh,520px\)\]/,'map viewport should be bounded to a responsive height');
 assert.match(picker,/MatMoveMap/,'map should use the shared MatMove MapLibre renderer');
 assert.doesNotMatch(picker,/mapFirst\?"fixed inset-0/,'map must not be fixed over the full viewport');
 assert.doesNotMatch(picker,/fixed inset-x-0 bottom-\[calc\(64px/,'location form must not be a fixed overlay');
 assert.match(picker,/Back to plan your ride/,'map back control must return to route planning after confirmation');
 assert.doesNotMatch(picker,/Back to Home/,'map-only Back must remain hidden while pickup and destination are being planned');
 assert.match(picker,/hasSelectedRoute&&onBackToSelection/,'map back must distinguish a selected route from a fresh map');
  assert.match(picker,/aria-label="Back to plan your ride"/,'the single map back arrow must provide the location edit action');
  assert.doesNotMatch(picker,/Change locations<\/button>/,'the duplicate location edit control must not appear');
 assert.match(ride,/bookingReady=\{Boolean\(pickupCoords && destinationCoords && !routeEditing\)\}/,'ride readiness must collapse location editing after route selection');
 assert.match(ride,/onRouteEditingChange=\{setRouteEditing\}/,'route edit state must remain controlled by the rider page');
 assert.match(app,/onBack=\{\s*\(\) =>\s*setActiveSection\('home'\)\s*\}/,'map back action must return to the MatMove home section');
});

test('ride vehicle selector and map pins use branded visual markers instead of plain text or default pins',async()=>{
 const [ride,picker]=await Promise.all([
  read('../src/pages/RiderDashboard.tsx'),
  read('../src/components/RideLocationPicker.tsx')
 ]);
 assert.match(ride,/CarFront, Bike, Truck/);
 assert.match(ride,/Choose \$\{label\}/);
 assert.match(ride,/bg-gradient-to-br from-emerald-50 via-white to-sky-50/);
 assert.match(ride,/Who is travelling\?/);
 assert.match(picker,/markerSvg/);
 assert.match(picker,/element\.innerHTML = markerSvg/,'map pin is rendered as a branded inline SVG');
 assert.match(picker,/draggable: true/);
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
 assert.match(page,/matmove-keke\.svg/);
 assert.match(page,/matmove-bike\.svg/);
 assert.match(page,/matmove-car\.svg/);
 assert.match(page,/matmove-van\.svg/);
});
test('MatMove vehicle artwork covers Keke, bike, car and van with branded green and blue details',async()=>{
 const [keke,bike,car,van]=await Promise.all([
  read('../public/matmove-keke.svg'),read('../public/matmove-bike.svg'),read('../public/matmove-car.svg'),read('../public/matmove-van.svg')
 ]);
 for(const svg of [keke,bike,car,van]){assert.match(svg,/<svg/);assert.match(svg,/linearGradient/);assert.match(svg,/#2/);}
 assert.match(keke,/viewBox="0 0 512 320"/);
 assert.match(bike,/viewBox="0 0 512 320"/);
});
test('saved Home and Work addresses render as bordered updateable cards',async()=>{
 const picker=await read('../src/components/RideLocationPicker.tsx');
 assert.ok(picker.includes('Save this {target}'));
 assert.match(picker,/border border-slate-200 bg-white px-2\.5 py-2/);
 assert.match(picker,/Update/);
});


test('Plan your ride is a persistent draggable glass sheet with three resting positions',async()=>{
 const picker=await read('../src/components/RideLocationPicker.tsx');
 assert.match(picker,/id=\{mapFirst\?'mm-ride-location-sheet'/);
 assert.match(picker,/locationSheetSnap/);
 assert.match(picker,/locationSheetDragging/);
 assert.match(picker,/position:'collapsed' as const/);
 assert.match(picker,/position:'half' as const/);
 assert.match(picker,/position:'expanded' as const/);
 assert.match(picker,/Math\.max\(164/);
 assert.match(picker,/fixed inset-x-0 bottom-\[calc\(76px\+env\(safe-area-inset-bottom\)\)\]/);
 assert.match(picker,/height:locationSheetDragging/);
 assert.match(picker,/height 260ms cubic-bezier\(\.22,1,\.36,1\)/);
 assert.match(picker,/Plan your ride/);
 assert.match(picker,/Pickup & destination/);
});
test('booking and active trip maps use the shared MapLibre renderer with touch gestures and no zoom controls',async()=>{
 const [picker,active,matmoveMap]=await Promise.all([
  read('../src/components/RideLocationPicker.tsx'),
  read('../src/components/ActiveTripMap.tsx'),
  read('../src/components/MatMoveMap.tsx')
 ]);
 assert.match(picker,/MatMoveMap/);
 assert.doesNotMatch(picker,/new google\\.maps\\.Map/);
 assert.doesNotMatch(picker,/google\\.maps\\.DirectionsRenderer/);
 assert.match(active,/MatMoveMap/);
 assert.match(active,/Route\.computeRoutes/);
 assert.doesNotMatch(active,/NavigationControl/);
 assert.match(matmoveMap,/scrollZoom: true/);
 assert.match(matmoveMap,/touchZoomRotate: true/);
 assert.match(matmoveMap,/dragPan: true/);
 assert.match(matmoveMap,/cooperativeGestures: true/);
 assert.match(matmoveMap,/AttributionControl\(\{ compact: false \}\)/);
 assert.match(matmoveMap,/showNavigationControls = false/);
 assert.doesNotMatch(active,/showNavigationControls/);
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
test('login and customer role onboarding use branded MatMove vehicle illustrations',async()=>{
 const shell=await read('../src/components/AuthShell.tsx');
 const onboarding=await read('../src/pages/OnboardingPages.tsx');
 assert.match(shell,/src="\/matmove-car\.svg"/);
 assert.match(shell,/src="\/matmove-bike\.svg"/);
 assert.match(onboarding,/illustration: '\/matmove-car\.svg'/);
 assert.match(onboarding,/illustration: '\/matmove-bike\.svg'/);
});


test('large customer workspaces remain lazy-loaded without importing Games into the customer app',async()=>{
 const app=await read('../src/App.tsx');
 assert.match(app,/lazy\(\(\)\s*=>\s*import\('@\/pages\/RiderDashboard'\)/);
 assert.match(app,/lazy\(\(\)\s*=>\s*import\('@\/pages\/DriverDashboard'\)/);
 assert.match(app,/lazy\(\(\)\s*=>\s*import\('@\/pages\/MerchantDashboard'\)/);
 assert.match(app,/lazy\(\(\)\s*=>\s*import\('@\/components\/ActivityAnalytics'\)/);
 assert.match(app,/lazy\(\(\)\s*=>\s*import\('@\/components\/MerchantAnalytics'\)/);
 assert.match(app,/<Suspense fallback=\{<CustomerWorkspaceLoading \/>\}>/);
 assert.match(app,/function CustomerWorkspaceLoading/);
 assert.doesNotMatch(app,/import\s*\{\s*RiderDashboard\s*\}\s*from\s*'@\/pages\/RiderDashboard'/);
 assert.doesNotMatch(app,/import\s*\{\s*DriverDashboard\s*\}\s*from\s*'@\/pages\/DriverDashboard'/);
 assert.doesNotMatch(app,/import\s*\{\s*MerchantDashboard\s*\}\s*from\s*'@\/pages\/MerchantDashboard'/);
});


test('customer Services remains separately lazy-loaded while Games is not imported or exposed',async()=>{
 const app=await read('../src/App.tsx','utf8');
 const portal=await read('../src/components/PortalHome.tsx','utf8');
 assert.match(app,/const PortalHome = lazy\(\(\)\s*=>\s*import\('@\/components\/PortalHome'\)\)/);
 assert.doesNotMatch(app,/import PortalHome from '@\/components\/PortalHome'/);
 assert.match(app,/<Suspense fallback=\{<CustomerWorkspaceLoading \/>\}>/);
 assert.doesNotMatch(app,/ArcadeGames|Games — Spin & Win|setViewingGames/);
 assert.doesNotMatch(portal,/ArcadeGames|Games & entertainment|gamesEnabled|customer_feature_status|MATMOVE GAMES|Play MatMove Games/);
 assert.doesNotMatch(portal,/lazy\(\(\)\s*=>\s*import\('@\/components\/ArcadeGames'\)/);
 assert.match(portal,/servicePage === 'travel'/);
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
 assert.match(app,/activeSection === 'trips' \|\| activeSection === 'delivery' \? 'trips'/,'Trip navigation should remain selected for Delivery requests');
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
 assert.match(app,/isWorkspaceVisible=\{activeSection === 'ride' \|\| activeSection === 'wallet'\}/);
 assert.match(app,/onOpenRequests=\{\(\) => setActiveSection\('ride'\)\}/);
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


test('Home dashboard makes swipe navigation obvious for every signed-in role',async()=>{
 const [home,css]=await Promise.all([read('../src/components/CustomerHome.tsx'),read('../src/index.css')]);
 assert.match(home,/Swipe or tap to explore/);
 assert.match(home,/mm-home-pagination/);
 assert.ok(home.includes("scrollTo({left:next*track.clientWidth,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})"));
 assert.match(home,/aria-label="Home dashboard slides"/);
 assert.match(css,/mm-home-panel-enter/);
 assert.match(css,/mm-home-pagination-dots/);
});


test('customer Home presents four interactive MatMove vehicles and carries the selected option into the existing booking flow',async()=>{
 const [home,css]=await Promise.all([read('../src/components/CustomerHome.tsx'),read('../src/index.css')]);
 for(const key of ['keke','bike','car','van']) assert.ok(home.includes(`key:'${key}'`));
 assert.match(home,/mm-home-vehicle-showcase/);
 assert.match(home,/mm-home-plan-ride-card/);
 assert.match(home,/Plan Your Ride/);
 assert.match(home,/mm-home-vehicle-card/);
 assert.ok(home.includes('aria-label={`Choose ${vehicle.label}`}'));
 assert.match(home,/aria-pressed=\{activeVehicle===index\}/);
 assert.match(home,/Choose a vehicle to book/);
 assert.match(home,/bookVehicle\(selectedVehicle\.key\)/);
 assert.match(home,/onNavigate\(merchant \? 'ride' : vehicle==='van' \? 'delivery' : 'ride'\)/);
 assert.match(home,/{!driver && <div className="mm-home-vehicle-showcase">/);
 assert.match(home,/mm-home-driver-hero/);
 assert.match(home,/sessionStorage\.setItem\('matmove:requested-vehicle-type',vehicle\)/);
 assert.match(home,/onNavigate\(merchant \? 'ride' : vehicle==='van' \? 'delivery' : 'ride'\)/);
 assert.match(css,/mm-home-vehicle-image/);
 assert.match(css,/mm-home-vehicle-arrive/);
 assert.match(css,/\.mm-home-vehicle-options \.mm-home-vehicle-card/);
 assert.match(css,/\.mm-home-plan-ride-card/);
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

test('vehicle booking selection survives sign-in and opens the current role workspace at Ride',async()=>{
 const [auth,app,authPages,rider,merchant]=await Promise.all([
  read('../src/context/AuthContext.tsx'),read('../src/App.tsx'),read('../src/pages/AuthPages.tsx'),
  read('../src/pages/RiderDashboard.tsx'),read('../src/pages/MerchantDashboard.tsx')
 ]);
 assert.match(auth,/postAuthDestination/);
 assert.match(auth,/customerPath\(current\)\}\?section=ride/);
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
 assert.match(shop,/handleAddToCart\(p\)/);
 assert.match(shop,/catalogCheckoutAllowed\(p\)/);
 assert.match(shop,/productWhatsAppUrl\(selectedProduct\)/);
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
 assert.match(home,/mm-home-vehicle-showcase/);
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
 assert.match(home,/className="mm-home-plan-ride-card mm-home-hero-primary"/);
 assert.match(home,/Plan Your Ride/);
 assert.match(home,/Choose a vehicle, pickup and destination/);
 assert.match(home,/text-sky-50/);
 assert.match(home,/text-sm leading-5 text-slate-600/);
 assert.match(home,/mm-home-vehicle-options/);
 assert.match(ride,/Plan your ride/);
 assert.match(ride,/min-h-\[52px\]/);
 assert.match(ride,/placeholder:text-slate-500/);
 assert.match(ride,/focus:ring-4 focus:ring-sky-100/);
 assert.match(ride,/text-sm leading-6 text-slate-700/);
 assert.match(ride,/bg-gradient-to-r from-emerald-700 to-sky-700/);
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
