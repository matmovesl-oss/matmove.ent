import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('customer navigation uses a scroll-aware four-tab dock without a manual show/hide control', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const start = app.indexOf('function PortalNavigation');
  const end = app.indexOf('function CustomerPortal', start);
  assert.ok(start >= 0 && end > start);
  const nav = app.slice(start, end);
  assert.match(nav, /const first = \{ id: 'home', section: 'home' as PortalSection, label: 'Home', icon: Home \};/);
  assert.match(nav, /role === 'driver'/);
  assert.match(nav, /id: 'ride'/);
  assert.match(nav, /label: 'Ride'/);
  assert.match(nav, /id: 'home'/);
  assert.match(nav, /label: 'Home'/);
  for (const entry of ["id: 'trips'", "id: 'services'", "id: 'wallet'"]) {
    assert.ok(nav.includes(entry), 'missing tab: ' + entry);
  }
  assert.match(nav, /section: 'trips'/);
  assert.match(nav, /section: 'services'/);
  assert.match(nav, /section: 'wallet'/);
  assert.match(nav, /addEventListener\('scroll'/);
  assert.match(nav, /data-scroll-hidden=\{scrollHidden/);
  assert.match(nav, /setScrollHidden\(true\)/);
  assert.match(nav, /setScrollHidden\(false\)/);
  assert.match(nav, /role === 'driver'/);
  assert.match(nav, /label: 'Ride'/);
  assert.match(nav, /forceHidden\?: boolean/);
  assert.doesNotMatch(nav, /collapsed|Show tabs|Hide tabs|mm-portal-nav-toggle|portal-nav-collapsed/);
  assert.match(nav, /hidden=\{forceHidden \|\| \(activeSection === 'ride' && role !== 'driver'\)\}/);
  assert.match(nav, /data-scroll-hidden=\{scrollHidden \? 'true' : 'false'\}/);
  assert.doesNotMatch(nav, /id: 'profile'|mm-portal-nav-indicator|mm-portal-nav-notch/);
  assert.match(app, /title="Profile"/);
  assert.match(app, /aria-label="Open your profile"/);
  assert.match(app, /<PortalNavigation/);
  assert.match(app, /forceHidden=\{activeSection === 'account'\}/);

  const driverDashboard = await readFile('src/pages/DriverDashboard.tsx', 'utf8');
  const driverHeaderStart = driverDashboard.indexOf('      <header className={');
  const driverHeaderEnd = driverDashboard.indexOf('      </header>', driverHeaderStart);
  const driverHeader = driverDashboard.slice(driverHeaderStart, driverHeaderEnd);
  assert.match(driverHeader, /GO ONLINE|GO OFFLINE/);
  assert.doesNotMatch(driverHeader, /Load wallet|Withdraw from wallet|Transfer between wallets/);
  assert.match(driverDashboard, /onAddMoney=/);
  assert.match(driverDashboard, /onSendMoney=/);
  assert.match(driverDashboard, /onWithdraw=/);
  const css = await readFile('src/index.css', 'utf8');
  assert.match(css, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
  assert.match(css, /\.mm-portal-nav\s*\{[^}]*position: fixed/);
  assert.match(css, /linear-gradient\(125deg, #063d84 0%, #0756a8 52%, #087fbe 100%\)/);
  assert.match(css, /color: #f7fbff !important/);
  assert.match(css, /rgba\(20,171,128/);
  assert.match(css, /padding-bottom: calc\(8rem \+ env\(safe-area-inset-bottom/);
  assert.match(css, /\.portal-shell:has\(\.mm-ride-booking-sheet\[data-snap-state="expanded"\]\) \.mm-portal-nav/);
  assert.match(css, /\.portal-shell:has\(\.fixed\.inset-0\) \.mm-portal-nav/);
  assert.match(css, /\.mm-portal-nav button\[aria-current="page"\] \.mm-portal-nav-icon \{[\s\S]*?opacity: 1 !important/);
  assert.match(css, /\.portal-shell \.mm-portal-nav \{[\s\S]*?flex-direction: row/);
  assert.match(css, /\.portal-shell \.mm-portal-nav\[data-scroll-hidden="true"\]/);
  assert.match(css, /\.portal-shell\[data-ride-fullscreen="true"\]/);
  assert.doesNotMatch(css, /\.mm-portal-nav-toggle/);

  const appSource = await readFile('src/App.tsx', 'utf8');
  const services = await readFile('src/components/PortalHome.tsx', 'utf8');
  assert.doesNotMatch(appSource, /ArcadeGames|viewingGames|Games — Spin & Win/);
  assert.doesNotMatch(services, /ArcadeGames|Games & entertainment|customer_feature_status|servicePage === 'games'/);
  const rider = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  assert.match(rider, /id="mm-ride-booking-sheet" data-snap-state=\{bookingSheetSnap\}/);
  assert.match(rider, /activeSection === 'ride' \? 'bottom-0'/);
});

test('MatMove startup splash holds for two seconds and uses the contained brand mark', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const css = await readFile('src/index.css', 'utf8');
  assert.match(app, /function MatMoveStartupSplash/);
  assert.match(app, /src="\/logo\.jpg"/);
  assert.match(app, /setTimeout\(\(\) => setShowStartupSplash\(false\), 2000\)/);
  assert.match(app, /if \(showStartupSplash\) return <MatMoveStartupSplash\/>/);
  assert.match(css, /\.mm-startup-logo-frame/);
  assert.match(css, /@keyframes mm-startup-logo-float/);
});

test('compact home routes ride intent, wallet and saved places without mounting the services hub', async () => {
  const home = await readFile('src/components/CustomerHome.tsx', 'utf8');
  const app = await readFile('src/App.tsx', 'utf8');
  assert.ok(home.includes('Plan Your Ride'));
  assert.ok(home.includes("onNavigate('ride')"));
  assert.ok(home.includes('Manage places'));
  assert.ok(home.includes("onNavigate('account')"));
  assert.equal(home.includes('Explore MatMove'), false);
  assert.ok(app.includes('<CustomerHome'));
  assert.ok(app.includes("activeSection === 'home' && role !== 'driver'"));
  assert.ok(app.includes('activeSection === \'services\' && <PortalHome'));
});

test('wallet has full-screen entry points from Account and Services', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const services = await readFile('src/components/PortalHome.tsx', 'utf8');
  assert.ok(app.includes('Wallet & payments'));
  assert.ok(app.includes('setViewingWallet(true)'));
  assert.ok(services.includes("onNavigate('wallet')"));
  assert.ok(/title: '(?:Wallet & payments|Earnings & wallet|Business wallet)'/.test(services));
  assert.ok(app.includes('onServices={() => setActiveSection(\'services\')}'));
});

test('ride booking uses the full map-first location picker for rider and merchant', async () => {
  const picker = await readFile('src/components/RideLocationPicker.tsx', 'utf8');
  const rider = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  const merchant = await readFile('src/pages/MerchantDashboard.tsx', 'utf8');
  const driver = await readFile('src/pages/DriverDashboard.tsx', 'utf8');
  assert.ok(picker.includes("layout === 'map-first'"));
  assert.ok(picker.includes('fixed inset-0 z-30 h-[100dvh]'));
  assert.ok(picker.includes('aria-label="Back to Home"'));
  assert.ok(picker.includes('bottom-0 z-40'));
  assert.ok(picker.includes('Use current location for pickup'));
  assert.ok(picker.includes('Choose on map'));
  assert.ok(picker.indexOf('Use current location for pickup') > picker.indexOf("id={mapFirst?'mm-ride-location-sheet':undefined}"));
  assert.ok(!picker.includes('Tap map to place'));
  assert.ok(!picker.includes('MapScrollCue'));
  assert.ok(picker.includes('mapFirst&&bookingReady&&!editingRoute&&<div'));
  assert.ok(picker.includes('onBackToSelection&&<button'));
  assert.ok(picker.includes('>Edit route</button>'));
  assert.ok(picker.includes('mapFirst&&onBack'));
  assert.ok(rider.includes('onBackToSelection={() => { setRouteEditing(true); setViewMode(\'new\'); setBookingSheetExpanded(true); }}'));
  assert.ok(merchant.includes('onBackToSelection={() => setRouteEditing(false)}'));
  assert.ok(picker.includes("Route selected"));
  assert.ok(!picker.includes("Change locations"));
  assert.ok(rider.includes('layout="map-first"'));
  assert.ok(merchant.includes('layout="map-first"'));
  assert.ok(rider.includes('max-h-[min(66dvh,700px)]'));
  assert.ok(merchant.includes('bookingReady={Boolean(pickupCoords && destinationCoords && !routeEditing)}'));
  assert.ok(driver.includes('clamp(340px, 58dvh, 620px)'));
  assert.ok(driver.includes('order-2 relative z-20'));

});

test('public welcome screen rotates five genuine geographic road previews and provides account entry', async () => {
  const landing = await readFile('src/pages/LandingPage.tsx', 'utf8');
  const map = await readFile('src/components/SierraLeoneMap.tsx', 'utf8');
  assert.ok(landing.includes("from:'Freetown'"));
  assert.ok(landing.includes("from:'Bo'"));
  assert.ok(landing.includes("from:'Makeni'"));
  assert.ok(landing.includes('SierraLeoneMap'));
  assert.ok(map.includes('not live tracking'));
  assert.ok(map.includes('Government of Sierra Leone / OCHA COD-AB SLE v02'));
  assert.ok(map.includes('mapbox://mapbox.country-boundaries-v1'));
  assert.ok(landing.includes('navigate(\'/login\')'));
  assert.ok(landing.includes('navigate(\'/signup\')'));
  assert.ok(landing.includes('setInterval'));
});

test('portal entry animates without delaying the authenticated session bootstrap', async () => {
  const home = await readFile('src/components/CustomerHome.tsx', 'utf8');
  const app = await readFile('src/App.tsx', 'utf8');
  const css = await readFile('src/index.css', 'utf8');
  assert.ok(home.includes('mm-portal-morph'));
  assert.ok(app.includes('const initialProfile='));
  assert.ok(app.includes('useState(!initialProfile)'));
  assert.ok(css.includes('@keyframes mm-portal-morph-in'));
});

test('all customer roles have a clear back path from services and role dashboards', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const services = await readFile('src/components/PortalHome.tsx', 'utf8');
  assert.ok(app.includes('Back to Services'));
  assert.ok(app.includes('Back to Home'));
  assert.ok(app.includes("activeSection === 'trips' ? (role === 'driver' ? 'trips' : 'services')"));
  assert.ok(app.includes("activeSection === 'ride' || activeSection === 'delivery' ? (role === 'driver' ? 'home' : 'ride')"));
  assert.ok(services.includes('aria-label="Back to Home"'));
  assert.ok(services.includes("onNavigate('home')"));
});

test('home geographic route movement can be paused, resumed and its selected route shared', async () => {
  const home = await readFile('src/components/CustomerHomeMap.tsx', 'utf8');
  const map = await readFile('src/components/SierraLeoneMap.tsx', 'utf8');
  assert.ok(home.includes('setIsPlaying'));
  assert.ok(home.includes('playing={isPlaying}'));
  assert.ok(home.includes('Share route'));
  assert.ok(home.includes('navigator.share'));
  assert.ok(home.includes('setActiveRoute'));
  assert.ok(map.includes('requestAnimationFrame'));
  assert.ok(map.includes('vehicleMarker'));
  assert.ok(map.includes('prefers-reduced-motion'));
});

test('Account Services entry is compact and the Services directory uses separate full-screen sections', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const services = await readFile('src/components/PortalHome.tsx', 'utf8');
  assert.match(app, /aria-label="Open services"/);
  assert.match(app, /className="mm-account-link mm-account-link-compact"/);
  const css = await readFile('src/index.css', 'utf8');
  assert.match(css, /\.mm-account-link\.mm-account-link-compact \{ min-height:56px/);
  assert.equal((services.match(/fixed inset-0 z-\[130\]/g) || []).length, 3);
  assert.match(app, /<b>Services<\/b>/);
  assert.match(services, /const coreServices = role === 'driver'/);
  assert.match(services, /const extraServices = \[/);
  assert.match(services, /const serviceRow =/);
  assert.match(services, /More from MatMove|Explore more/);
  assert.match(services, /fixed inset-0 z-\[100\]/);
  assert.match(services, /servicePage === 'travel'/);
  assert.match(services, /servicePage === 'concierge'/);
  assert.match(services, /panel === 'events' && <EventsModal/);
  assert.match(services, /fixed inset-0 z-\[120\]/);
  assert.match(services, /fixed inset-0 z-\[130\]/);
  assert.match(services, /Back to Services/);
});


test('Get Paid keeps receiving details private in-app and uses the direct provider link only', async () => {
  const panel = await readFile('src/components/ReceiveMoneyPanel.tsx', 'utf8');
  assert.match(panel, /Your MatMove payment link/);
  assert.match(panel, /SLE payment link/);
  assert.match(panel, /Copy link/);
  assert.match(panel, /Share link/);
  assert.match(panel, /Your account IDs are kept off the wallet overview; open Wallet Details/);
  assert.doesNotMatch(panel, /monime_account_id|usdWallet|receiving account|Copy account ID/);
  assert.match(panel, /https:\/\/pay\.monime\.io/);
  assert.match(panel, /navigator\.clipboard\.writeText\(value\)/);
  assert.match(panel, /setTimeout\(\(\) => setCopiedLabel\(''\), 1000\)/);
  assert.doesNotMatch(panel, /MatMove-branded|personal MatMove payment page|Create my pay link|receive_link_manage/);
});

test('customer header keeps the bell beside Quick guide on Home and uses the dedicated Account inbox', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const home = await readFile('src/components/CustomerHome.tsx', 'utf8');
  assert.ok(app.includes("activeSection==='home'&&("));
  assert.ok(!app.includes("activeSection==='account'&&("));
  assert.ok(app.includes('variant="account"'));
  assert.match(app, /header-notifications:/);
  assert.match(app, /Quick guide/);
  assert.match(app, /const AccountIdentity = lazy\(/);
  assert.match(home, /Hello, \{name\}\./);
  assert.doesNotMatch(app, /Where to, \{profile\?\.first_name/);
});


test('wallet cash review shows one back arrow without the outer wallet back control', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const rider = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  const review = await readFile('src/components/CashPaymentReview.tsx', 'utf8');
  assert.match(app, /!rideFullscreen && activeSection !== 'home' && activeSection !== 'services' && activeSection !== 'wallet'/);
  assert.match(app, /!cashReviewOpenInWallet && <div className="mx-auto mb-3 max-w-6xl">/);
  assert.match(app, /onCashReviewChange=\{setCashReviewOpenInWallet\}/);
  assert.match(rider, /onCashReviewChange\?\.\(true\)/);
  assert.match(rider, /onCashReviewChange\?\.\(false\)/);
  assert.match(rider, /<CashPaymentReview userId=\{profile\.id\} role="rider" onBack=\{\(\) => \{ setCashReviewOpen\(false\); onCashReviewChange\?\.\(false\); \}\} \/>/);
  assert.equal((review.match(/aria-label="Back to Wallet"/g) || []).length, 1);
});

test('customer-facing screens do not render animated loader or spinner icons', async () => {
  const paths = [
    'src/pages/RiderDashboard.tsx',
    'src/pages/DriverDashboard.tsx',
    'src/pages/MerchantDashboard.tsx',
    'src/components/PortalHome.tsx',
    'src/components/WalletTopUp.tsx',
    'src/components/FareNegotiation.tsx',
    'src/services/FareNegotiation.tsx',
    'src/components/SupportMediaPage.tsx',
    'src/components/DocumentUpload.tsx',
    'src/components/AccountProfile.tsx',
    'src/components/NotificationPreferences.tsx',
    'src/pages/ReceivePayLinkPage.tsx',
  ];
  for (const path of paths) {
    const source = await readFile(new URL('../' + path, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /\bLoader2\b|\bLoaderCircle\b|animate-spin/, path + ' still contains a visible spinner');
  }
});
