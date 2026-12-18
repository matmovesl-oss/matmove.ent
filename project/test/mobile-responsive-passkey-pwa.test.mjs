import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('MatMove customer app has compact responsive rules for phone and landscape layouts', async () => {
  const css = await readFile('src/index.css', 'utf8');
  assert.match(css, /min-width:\s*320px/);
  assert.match(css, /--mm-page-title:\s*clamp\(/);
  assert.match(css, /@media\s*\(max-width:\s*360px\)/);
  assert.match(css, /@media\s*\(max-width:\s*640px\)/);
  assert.match(css, /orientation:\s*landscape/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /overflow-x:\s*hidden/);
  assert.match(css, /min-height:\s*44px/);
  assert.match(css, /input, select, textarea\s*\{\s*font-size:\s*16px/);
});

test('customer sign-in uses Supabase verified passkeys and keeps password fallback', async () => {
  const [auth, context, profile, client] = await Promise.all([
    readFile('src/pages/AuthPages.tsx', 'utf8'),
    readFile('src/context/AuthContext.tsx', 'utf8'),
    readFile('src/components/AccountProfile.tsx', 'utf8'),
    readFile('src/lib/supabase.ts', 'utf8'),
  ]);
  assert.match(auth, /signInWithPasskey/);
  assert.match(auth, /Sign in with a passkey/);
  assert.match(auth, /Use your password or Google sign-in/);
  assert.match(context, /supabase\.auth\.signInWithPasskey\(\)/);
  assert.match(context, /getCustomerSession\(\)/);
  assert.match(profile, /supabase\.auth\.registerPasskey\(\)/);
  assert.match(profile, /supabase\.auth\.passkey\.list\(\)/);
  assert.match(profile, /supabase\.auth\.passkey\.delete\(/);
  assert.match(profile, /Biometrics/);
  assert.match(profile, /Face ID or fingerprint on this device/);
  assert.match(profile, /min-h-\[48px\]/);
  assert.doesNotMatch(profile, /Supabase Auth/);
  assert.match(profile, /Device passkeys are not enabled for MatMove yet/);
  assert.match(auth, /Passkey sign-in is not enabled for MatMove yet/);
  assert.match(client, /experimental:\s*\{\s*passkey:\s*true\s*\}/);
  assert.match(client, /VITE_SUPABASE_ANON_KEY/);
  assert.doesNotMatch(client, /SERVICE_ROLE|SECRET_KEY/i);
});

test('Account Security keeps customer passkey management without a numeric app passcode', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const profile = await readFile('src/components/AccountProfile.tsx', 'utf8');
  assert.ok(app.includes("activePanel === 'security'"));
  assert.ok(app.includes('<b>Security</b>'));
  assert.ok(app.includes('<PasskeySecurity key={profile.id} userId={profile.id}/>'));
  assert.ok(profile.includes('export function PasskeySecurity'));
  assert.ok(app.includes('const PasskeySecurity = lazy('));
  assert.doesNotMatch(app, /CustomerPasscode|CustomerAppSecurity|App passcode|Lock app|forgot-passcode|reset-passcode/i);
  assert.doesNotMatch(profile, /MatMove passcode/);
});

test('customer app contains no numeric passcode setup, recovery or lock controls', async () => {
  const [app, login, recovery, reset, authService] = await Promise.all([
    readFile('src/App.tsx', 'utf8'),
    readFile('src/pages/AuthPages.tsx', 'utf8'),
    readFile('src/pages/PasswordPages.tsx', 'utf8'),
    readFile('src/pages/UpdatePassword.tsx', 'utf8'),
    readFile('src/services/authService.ts', 'utf8'),
  ]);
  assert.match(app, /return <PortalContent \/>/);
  assert.doesNotMatch(app, /CustomerPasscode|CustomerAppSecurity|deletePin|matmove_customer_passcode|forgot-passcode|reset-passcode|Lock app/i);
  assert.doesNotMatch(login, /Forgot passcode|forgot-passcode|reset-passcode/i);
  assert.doesNotMatch(recovery, /passcode|Passcode/i);
  assert.doesNotMatch(reset, /passcode|Passcode|customerPasscode/i);
  assert.doesNotMatch(authService, /resetPasscode|reset-passcode/);
  assert.match(app, /<PasskeySecurity key=\{profile\.id\} userId=\{profile\.id\}\/\>/);
});

test('wallet cards use the actual MatMove brand logo instead of a generic wallet icon', async () => {
  const wallets = await readFile('src/components/WalletCards.tsx', 'utf8');
  assert.match(wallets, /<img src="\/logo\.jpg" alt="MatMove"/);
  assert.doesNotMatch(wallets, /<Wallet className=/);
  assert.doesNotMatch(wallets, /wallet-icon\.png/);
});

test('customer home uses the MatMove wordmark instead of the M-only logo', async () => {
  const home = await readFile('src/components/PortalHome.tsx', 'utf8');
  assert.match(home, /<span className="text-sm font-black tracking-tight text-slate-950">MATMOVE<\/span>/);
  assert.equal(home.includes('<div className="mm-brand"><img src="/logo.jpg"'), false);
});

test('PWA shell does not cache API, authentication or private user data', async () => {
  const [html, manifest, worker] = await Promise.all([
    readFile('index.html', 'utf8'),
    readFile('public/manifest.webmanifest', 'utf8'),
    readFile('public/sw.js', 'utf8'),
  ]);
  assert.match(html, /rel="manifest"/);
  assert.match(html, /viewport-fit=cover/);
  const app = JSON.parse(manifest);
  assert.equal(app.name, 'MatMove');
  assert.equal(app.display, 'standalone');
  assert.ok(app.icons.some(icon => icon.src === '/logo.jpg'));
  assert.match(worker, /url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(worker, /auth\|wallet\|payment\|transaction\|profile\|booking/i);
  assert.match(worker, /APP_SHELL/);
  assert.match(worker, /offline\.html/);
  assert.ok(worker.includes("return (await caches.match('/index.html')) || (await caches.match('/')) || (await caches.match('/offline.html'))"), 'offline navigation must prefer the cached app shell over the fallback page');
});

test('customer account uses compact arrow rows and focused profile, referral and policy screens', async () => {
  const [app, css, profile] = await Promise.all([
    readFile('src/App.tsx', 'utf8'),
    readFile('src/index.css', 'utf8'),
    readFile('src/components/AccountProfile.tsx', 'utf8'),
  ]);
  assert.match(app, /setActivePanel\('profile'\)/);
  assert.match(app, /setActivePanel\('invite'\)/);
  assert.match(app, /setActivePanel\('policy'\)/);
  assert.match(app, /className="mm-account-row"/);
  assert.match(app, /Account & verified details/);
  assert.match(app, /Verified · Locked/);
  assert.match(app, /setViewingAnalytics\(true\)/);
  assert.match(app, /setViewingCartOrders\(true\)/);
  assert.match(app, /Support Media/);
  assert.match(app, /Request Account Deletion/);
  assert.match(css, /\.mm-account-row/);
  assert.match(css, /@media\(max-width:420px\)/);
  assert.match(profile, /<PasskeySecurity userId=\{userId\}\/>/);
});

test('Trips uses compact cards and only exposes full receipts after verified payment settlement', async () => {
  const trips = await readFile('src/components/TripHistory.tsx', 'utf8');
  assert.ok(trips.includes("{showAllTrips?'All trips':'Trips'}"));
  assert.match(trips, /View full receipt/);
  assert.match(trips, /info\.status!=='settled'/);
  assert.match(trips, /driverConfirmed && customerConfirmed/);
  assert.match(trips, /return t\.status==='completed'/);
  assert.match(trips, /paymentConfirmed\(t\)/);
  assert.match(trips, /max-w-3xl/);
  assert.doesNotMatch(trips, /Unfinished requests/);
  assert.doesNotMatch(trips, /Time period/);
  assert.match(trips, /Download \/ Share full receipt PDF/);
  assert.match(trips, /Physical cash return/);
  assert.doesNotMatch(trips, /Needs payment review/);
  assert.doesNotMatch(trips, /Cash return: \{t\.cashReturn/);
});


 
test('production passkey domain, uncluttered ride planner and receipt close control are correct', async () => {
  const [map, trips, biometricGuide] = await Promise.all([
    readFile('src/components/RideLocationPicker.tsx', 'utf8'),
    readFile('src/components/TripHistory.tsx', 'utf8'),
    readFile('docs/MOBILE_RESPONSIVE_BIOMETRIC_PWA.md', 'utf8'),
  ]);
  assert.equal(map.includes('SIERRA LEONE · LIVE MAP'), false);
  assert.ok(map.includes('aria-label="Use current location for pickup"'));
  assert.ok(map.includes('Choose on map'));
  assert.ok(map.indexOf('Use current location for pickup') > map.indexOf("id={mapFirst?'mm-ride-location-sheet':undefined}"));
  assert.ok(!map.includes('Tap map to place'));
  assert.ok(map.includes('Plan your ride'));
  assert.equal(map.includes('Pickup · Destination'), false);
  assert.equal(map.includes('FREETOWN · LIVE MAP'), false);
  assert.ok(trips.includes('h-8 min-h-8 shrink-0 items-center justify-center whitespace-nowrap'));
  assert.ok(trips.includes('text-xs font-semibold leading-none">Close</button>'));
  assert.ok(biometricGuide.includes('Relying Party ID to matmove.space'));
  assert.ok(biometricGuide.includes('https://matmove.space and https://www.matmove.space'));
  assert.ok(biometricGuide.includes('preview hostname'));
});

test('offline navigation returns the cached MatMove app shell, never caches private API data, and keeps versioned assets ready', async () => {
  const worker = await readFile('public/sw.js', 'utf8');
  assert.match(worker, /const CACHE_NAME = 'matmove-shell-v[0-9]+'/);
  assert.match(worker, /return \(await caches\.match\('\/index\.html'\)\) \|\| \(await caches\.match\('\/'\)\) \|\| \(await caches\.match\('\/offline\.html'\)\)/);
  assert.match(worker, /url\.pathname\.startsWith\('\/api\/'\)/);
  assert.match(worker, /precacheBuildAssets\(cache\)/);
  assert.match(worker, /fetch\('\/manifest\.json'/);
  assert.match(worker, /Object\.values\(manifest\)/);
  assert.match(worker, /entry\.file/);
  assert.match(worker, /entry\.css/);
  assert.match(worker, /entry\.assets/);
  assert.match(worker, /isVersionedViteAsset/);
  assert.match(worker, /Only same-origin, hashed Vite build assets are cached/);
  assert.doesNotMatch(worker, /cache\.put\([^\n]*(?:wallet|payment|transaction|profile|booking)Data/i);
});

test('wallet background refresh keeps only a minimal last-confirmed snapshot and never replaces it with a loading state on network loss', async () => {
  const home = await readFile('src/components/PortalHome.tsx', 'utf8');
  assert.match(home, /readWalletSnapshot\(uid\)/);
  assert.match(home, /writeWalletSnapshot\(uid, data, savedAt\)/);
  assert.match(home, /A failed background refresh must never erase a previously confirmed balance/);
  assert.match(home, /Wallet details will appear when you reconnect/);
  assert.doesNotMatch(home, /Loading wallet…/);
  assert.match(home, /Never cache account IDs/);
  const apiFetch = await readFile('src/lib/apiFetch.ts', 'utf8');
  assert.match(apiFetch, /if \(typeof navigator !== 'undefined' && !navigator\.onLine\)/);
  assert.match(apiFetch, /This server request was not sent/);
});

test('Events Hub has a compact always-visible close control and a clear empty-events message', async () => {
  const home = await readFile('src/components/PortalHome.tsx', 'utf8');
  assert.match(home, /No events currently available/);
  assert.match(home, /eventsError && events.length === 0/);
  assert.match(home, /New events posted by MatMove will appear here/);
  assert.match(home, /aria-label="Close Events Hub"/);
  assert.match(home, /max-h-\[min\(88dvh,900px\)\]/);
  assert.match(home, /disabled=\{busy \|\| !networkOnline\}/);
});

test('Rider ride header stays out of the Home booking flow and all customer sections show the global offline state', async () => {
  const rider = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  const app = await readFile('src/App.tsx', 'utf8');
  assert.match(rider, /activeSection === 'wallet' \|\| activeSection === 'home' \|\| activeSection === 'ride' \? 'hidden' : ''/);
  assert.match(rider, /disabled=\{!networkOnline \|\| !canLoad \|\| !hasSleAccount/);
  assert.match(rider, /disabled=\{!networkOnline \|\| !canSend \|\| !hasSleAccount/);
  assert.ok(app.includes('function OfflineStatus(){'));
  assert.equal(app.split('<OfflineStatus />').length - 1, 2);
  assert.match(app, /Offline mode · saved information only/);
});


test('PWA manifest declares correctly sized MatMove icons for Android installation', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const manifestText = await readFile(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8');
  const manifest = JSON.parse(manifestText);
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest"\s*\/>/);
  assert.equal(manifest.name, 'MatMove');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.id);
  const icon192 = manifest.icons.find(icon => icon.sizes === '192x192');
  const icon512 = manifest.icons.find(icon => icon.sizes === '512x512');
  assert.ok(icon192, 'a 192x192 install icon must be declared');
  assert.ok(icon512, 'a 512x512 install icon must be declared');
  assert.equal(icon192.type, 'image/svg+xml');
  assert.equal(icon512.type, 'image/svg+xml');
  assert.match(icon192.purpose, /maskable/);
  assert.match(icon512.purpose, /maskable/);
  const [svg192, svg512] = await Promise.all([
    readFile(new URL('../public/icons/matmove-192.svg', import.meta.url), 'utf8'),
    readFile(new URL('../public/icons/matmove-512.svg', import.meta.url), 'utf8'),
  ]);
  assert.match(svg192, /width="192" height="192"/);
  assert.match(svg512, /width="512" height="512"/);
  assert.match(svg192, /data:image\/jpeg;base64,/);
  assert.match(svg512, /data:image\/jpeg;base64,/);
});

