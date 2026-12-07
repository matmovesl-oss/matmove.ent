import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const css = await readFile(new URL('../src/index.css', import.meta.url), 'utf8');
const premium = await readFile(new URL('../src/styles/premium-theme.css', import.meta.url), 'utf8');
const wallet = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
const documentUpload = await readFile(new URL('../src/components/DocumentUpload.tsx', import.meta.url), 'utf8');
const home = await readFile(new URL('../src/components/CustomerHome.tsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
const merchant = await readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8');
const announcements = await readFile(new URL('../src/components/CustomerHomePosts.tsx', import.meta.url), 'utf8');
const publicUpdates = await readFile(new URL('../src/components/PublicHomepagePosts.tsx', import.meta.url), 'utf8');

test('customer portal exposes the shared glass theme and green-blue palette', () => {
  assert.match(css, /--mm-glass:\s*rgba\(255, 255, 255,/);
  assert.match(css, /--green:\s*#109b71/);
  assert.match(css, /--blue:\s*#1769e0/);
  assert.match(css, /backdrop-filter:\s*blur\(17px\)/);
  assert.match(css, /family=Manrope/);
  assert.match(css, /family=Sora/);
});

test('customer home uses reusable glass hero and glass action tiles', () => {
  assert.match(home, /mm-glass-hero/);
  assert.ok((home.match(/mm-glass-tile/g) || []).length >= 3);
  assert.match(home, /accent:'bg-sky-50 text-sky-700'/);
  assert.match(home, /accent:'bg-blue-50 text-blue-700'/);
});

test('portal section changes use the blur-and-horizontal-shift transition', () => {
  assert.match(css, /mm-section-glass-in/);
  assert.match(css, /filter:\s*blur\(9px\)/);
  assert.match(css, /translate3d\(13px, 3px, 0\)/);
  assert.match(app, /sectionTransitioning/);
  assert.match(app, /mm-section-enter/);
});

test('glass motion and controls respect reduced-motion preferences', () => {
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /mm-section-enter, \.portal-shell \.mm-portal-morph\s*\{\s*animation:\s*none/s);
  assert.match(css, /\.portal-shell \.mm-portal-nav/);
});


test('rounded white panels across account, wallet, trips and service sections use glass styling', () => {
  assert.match(css, /\.portal-shell :is\(div, section, article, aside, form\)\[class\*="rounded-"\]\[class~="bg-white"\]/);
  assert.match(css, /linear-gradient\(145deg, rgba\(255,255,255,\.88\), rgba\(242,249,255,\.72\)\)/);
  assert.match(css, /backdrop-filter: blur\(17px\) saturate\(145%\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});


test('customer announcements and public homepage updates use dedicated glass surfaces', () => {
  assert.match(css, /mm-glass-announcements/);
  assert.match(css, /mm-glass-announcement-card/);
  assert.match(css, /mm-glass-public-updates/);
  assert.match(announcements, /mm-glass-announcements/);
  assert.match(announcements, /mm-glass-announcement-card/);
  assert.match(publicUpdates, /mm-glass-public-updates/);
  assert.match(publicUpdates, /mm-glass-announcement-card/);
});

test('customer app uses a polished glass sync screen instead of a bare loading spinner', () => {
  assert.match(app, /Syncing your MatMove experience/);
  assert.match(app, /backdrop-blur-2xl/);
  assert.match(app, /mm-sync-morph/);
  assert.doesNotMatch(app, /motion-safe:animate-spin/);
  assert.match(css, /@keyframes mm-glass-morph/);
  assert.match(app, /Securely reconnecting your account/);
  assert.match(app, /Syncing your account and onboarding progress/);
  assert.doesNotMatch(app, /w-10 h-10 border-4 border-blue-600 border-t-transparent/);
  assert.doesNotMatch(app, /Loading MatMove…/);
});

test('merchant workspace roots participate in the shared glass system', () => {
  assert.match(merchant, /mm-merchant-workspace/);
  assert.match(css, /\.portal-shell \.mm-merchant-workspace/);
  assert.match(css, /--mm-glass-depth-hover/);
});


test('wallet balances use a responsive touch carousel with snap navigation and an animated active pagination dot',()=>{
  assert.match(wallet,/mm-wallet-rail/);
  assert.match(wallet,/aria-roledescription="carousel"/);
  assert.match(wallet,/scrollTo\(\{left: walletCardStride\(el\) \* next/);
  assert.match(wallet,/requestAnimationFrame/);
  assert.match(wallet,/mm-wallet-pagination/);
  assert.match(wallet,/mm-wallet-dot/);
  assert.match(css,/\.mm-wallet-rail[\s\S]*scroll-snap-type:x mandatory/);
  assert.match(css,/\.mm-wallet-dot\.is-active[\s\S]*width:23px/);
  assert.match(css,/prefers-reduced-motion:reduce/);
  assert.match(wallet,/monime_account_id/);
  assert.match(wallet,/createUsd\(\)/);
  assert.match(wallet,/sleWallet/);
  assert.match(wallet,/usdWallet/);
  assert.doesNotMatch(wallet,/Choose wallet/);
});


test('MatMove appearance provides Light, Dark and System modes across customer roles', async () => {
  const context = await readFile(new URL('../src/context/AppearanceContext.tsx', import.meta.url), 'utf8');
  const settings = await readFile(new URL('../src/components/AppearanceSettings.tsx', import.meta.url), 'utf8');
  const entry = await readFile(new URL('../src/main.tsx', import.meta.url), 'utf8');
  assert.ok(context.includes("AppearanceMode = 'light' | 'dark' | 'system'"));
  assert.ok(context.includes('document.documentElement.dataset.matmoveTheme = resolved'));
  assert.match(context, /STORAGE_KEY/);
  assert.match(settings, /Light/);
  assert.match(settings, /Dark/);
  assert.match(settings, /System/);
  assert.match(entry, /AppearanceProvider/);
  assert.ok(premium.includes('html[data-matmove-theme="dark"]'));
  assert.match(premium, /prefers-reduced-motion: reduce/);
});

test('wallet swipe cards reveal the next currency and animate the active stacked card', () => {
  assert.ok(wallet.includes('data-wallet-index={index}'));
  assert.ok(wallet.includes('data-active={active === index'));
  assert.ok(premium.includes('flex: 0 0 calc(100% - 36px)'));
  assert.ok(premium.includes('.mm-wallet-panel[data-active="true"]'));
  assert.match(premium, /scroll-snap-type: x mandatory/);
});

test('public landing map explicitly disables zoom and refits at the country bounds', async () => {
  const map = await readFile(new URL('../src/components/SierraLeoneMap.tsx', import.meta.url), 'utf8');
  const landing = await readFile(new URL('../src/pages/LandingPage.tsx', import.meta.url), 'utf8');
  assert.ok(landing.includes('showZoomControls={false}'));
  assert.ok(map.includes('scrollZoom: showZoomControls'));
  assert.ok(map.includes('touchZoomRotate: showZoomControls'));
  assert.ok(map.includes('if (showZoomControls) created.addControl'));
  assert.ok(map.includes('{showZoomControls && <div'));
  assert.ok(map.includes('created.fitBounds([[-13.42, 6.95], [-10.18, 10.02]]'));
});


test('KYC capture opens the device camera for every document and keeps file upload as fallback', () => {
  assert.ok(documentUpload.includes("capture={type==='selfie'?'user':'environment'}"));
  assert.ok(documentUpload.includes("type==='selfie'?'Take selfie':'Take photo'"));
  assert.ok(documentUpload.includes("type==='selfie'?'image/jpeg,image/png,image/webp':'image/jpeg,image/png,image/webp,application/pdf'"));
  assert.ok(documentUpload.includes('cameraInput.current?.click()'));
  assert.ok(documentUpload.includes('fileInput.current?.click()'));
  assert.ok(documentUpload.includes('uploadKycFile(file,userId,type)'));
});


test('Level 1 onboarding collects verified email and a private profile photo before moving to Level 2', async () => {
  const onboarding = await readFile(new URL('../src/pages/OnboardingPages.tsx', import.meta.url), 'utf8');
  const profile = await readFile(new URL('../src/components/AccountProfile.tsx', import.meta.url), 'utf8');
  const personal = onboarding.slice(onboarding.indexOf('export function PersonalInfoPage'), onboarding.indexOf('export function IdentityPage'));
  assert.match(personal, /Email address \(verified\)/);
  assert.match(personal, /readOnly/);
  assert.match(personal, /<AccountProfile/);
  assert.match(personal, /onboardingMode/);
  assert.match(personal, /profilePhotoReady/);
  assert.match(personal, /navigate\('\/onboarding\/identity'\)/);
  assert.match(profile, /capture=\{onboardingMode\?'user':undefined\}/);
  assert.match(profile, /Take a profile photo to complete Level 1 account verification/);
  assert.match(profile, /matmove_save_account_presentation/);
});

test('role identity and KYC uploads progress automatically, with Level 2 Rider skip only after Level 1', async () => {
  const onboarding = await readFile(new URL('../src/pages/OnboardingPages.tsx', import.meta.url), 'utf8');
  const role = onboarding.slice(onboarding.indexOf('export function RoleSelectionPage'), onboarding.indexOf('export function PersonalInfoPage'));
  const identity = onboarding.slice(onboarding.indexOf('export function IdentityPage'), onboarding.indexOf('export function DocumentsPage'));
  const documents = onboarding.slice(onboarding.indexOf('export function DocumentsPage'), onboarding.indexOf('export function SelfiePage'));
  const selfie = onboarding.slice(onboarding.indexOf('export function SelfiePage'), onboarding.indexOf('export function SubmittedPage'));
  assert.doesNotMatch(role, /Skip Level 2|Continue to Rider services without completing KYC/);
  assert.match(identity, /const identityReady = Boolean/);
  assert.match(identity, /navigate\('\/onboarding\/documents'\)/);
  assert.match(documents, /Skip Level 2 for now/);
  assert.match(documents, /await saveDraft\(\)/);
  assert.match(documents, /setActiveRole\('rider'\)/);
  assert.match(documents, /navigate\('\/customer\/rider'/);
  assert.match(documents, /navigate\('\/onboarding\/selfie'/);
  assert.match(selfie, /navigate\(nextStep\)/);
});

test('KYC confirmation is animated only on the submitted or approved success screen', async () => {
  const onboarding = await readFile(new URL('../src/pages/OnboardingPages.tsx', import.meta.url), 'utf8');
  const styles = await readFile(new URL('../src/styles/premium-theme.css', import.meta.url), 'utf8');
  assert.match(onboarding, /mm-kyc-success-mark/);
  assert.match(styles, /mm-kyc-success-in/);
  assert.match(styles, /mm-kyc-check-draw/);
  assert.match(styles, /mm-kyc-dither-burst/);
});


test('customer Safety & Emergency creates incidents through the protected incident service', async () => {
  const screen = await readFile(new URL('../src/components/SafetyEmergency.tsx', import.meta.url), 'utf8');
  const migration = await readFile(new URL('../supabase/migrations/20261207153000_matmove_safety_emergency_v1.sql', import.meta.url), 'utf8');
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /activePanel === 'safety'/);
  assert.match(app, /import\('\@\/components\/SafetyEmergency'\)/);
  assert.match(screen, /matmove_emergency_customer_open/);
  assert.match(screen, /p_customer_role:role/);
  assert.match(screen, /p_booking_id:activeBooking\?\.id/);
  assert.match(screen, /navigator\.geolocation\.getCurrentPosition/);
  assert.match(screen, /tel:\+23290330362/);
  assert.match(screen, /MatMove support is not a police, ambulance or emergency-response service/);
  assert.match(migration, /matmove_emergency_admin_actor/);
  assert.match(migration, /matmove_admin_can\('support'\)/);
  assert.match(migration, /customer_id=\(select auth\.uid\(\)\)/);
  assert.match(migration, /matmove_emergency_admin_update/);
  assert.match(migration, /matmove_emergency_admin_reply/);
  assert.match(migration, /assigned_to uuid references auth\.users/);
});
