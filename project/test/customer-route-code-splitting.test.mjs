import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const catalog = readFileSync(new URL('../src/components/ProductCatalog.tsx', import.meta.url), 'utf8');
const money = readFileSync(new URL('../src/lib/catalogMoney.ts', import.meta.url), 'utf8');
const navigation = readFileSync(new URL('../src/lib/customerHelpNavigation.ts', import.meta.url), 'utf8');
const recovery = readFileSync(new URL('../src/pages/UpdatePassword.tsx', import.meta.url), 'utf8');

const lazyComponents = [
'InviteEarn', 'MatMoveHelp', 'SupportMediaPage', 'NotificationBell',
  'ReceivePayLinkPage', 'ReceivePaymentCompletePage', 'CustomerHome', 'PortalGuide',
  'AccountProfile', 'MerchantCheckout', 'AccountPolicy',
  'RoleSelectionPage', 'KycWorkspace', 'PersonalInfoPage', 'IdentityPage', 'DocumentsPage',
  'SelfiePage', 'VehicleSelectionPage', 'ReviewPage', 'SubmittedPage', 'VerificationPage'
];

test('customer portal and onboarding modules load lazily behind a route fallback', () => {
  for (const name of lazyComponents) assert.ok(app.includes('const ' + name + ' = lazy('), name + ' should be lazy loaded');
  assert.match(app,/const PasskeySecurity = lazy\(/);
  assert.ok(app.includes('<Suspense fallback='));
  assert.ok(app.includes('<Suspense fallback={null}><MatMoveHelp'));
  assert.match(app, /aria-label="Open your profile"/);
  assert.ok(app.includes('<UserCircle size={20}/>'));
});

test('the customer portal no longer bundles a local passcode or app-lock feature', () => {
  assert.doesNotMatch(app,/CustomerPasscode|CustomerAppSecurity|customerPasscode|portalPrivacy|Lock app|App passcode/);
  assert.ok(app.includes('return <PortalContent />;'));
  assert.ok(app.includes("from '@/services/authService'") || app.includes("from '@/pages/AuthPages'"));
  assert.ok(recovery.includes("supabase.auth.updateUser({ password })"));
  assert.doesNotMatch(recovery,/passcode|customerPasscode/i);
  assert.equal(app.includes("from '@/components/ProductCatalog'"), false);
  assert.equal(app.includes("from '@/components/MatMoveHelp'"), false);
  assert.ok(catalog.includes("from '@/lib/catalogMoney'"));
  assert.match(money, /export function catalogMoney/);
  assert.match(money, /export function catalogCheckoutAllowed/);
  assert.match(navigation, /export function customerHelpSection/);
});

test('customer public, recovery, payment and role routes are preserved', () => {
  for (const path of ['/auth/callback', '/pay/complete', '/pay/:slug', '/login', '/signup',
    '/forgot-password', '/reset-password', '/select-role', '/onboarding/personal',
    '/onboarding/identity', '/onboarding/documents', '/onboarding/selfie',
    '/onboarding/vehicle', '/onboarding/review', '/onboarding/submitted',
    '/verification', '/customer/*']) {
    assert.ok(app.includes('path="' + path + '"'), 'missing route ' + path);
  }
  assert.ok(app.includes('<CustomerPortal />'));
});

test('lazy module changes preserve the shared customer role resolver and portal session guard', () => {
  assert.ok(app.includes("import { resolveCustomerRole } from '../shared/customer-access.js'"));
  assert.ok(app.includes('if (!session) {'));
  assert.ok(app.includes('/login?returnTo=customer'));
  assert.doesNotMatch(app,/CustomerPasscode|CustomerAppSecurity|customerPasscode/);
});
