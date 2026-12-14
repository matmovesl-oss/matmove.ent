import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const catalog = readFileSync(new URL('../src/components/ProductCatalog.tsx', import.meta.url), 'utf8');
const money = readFileSync(new URL('../src/lib/catalogMoney.ts', import.meta.url), 'utf8');
const navigation = readFileSync(new URL('../src/lib/customerHelpNavigation.ts', import.meta.url), 'utf8');
const recovery = readFileSync(new URL('../src/pages/UpdatePassword.tsx', import.meta.url), 'utf8');
const authPages = readFileSync(new URL('../src/pages/AuthPages.tsx', import.meta.url), 'utf8');
const authService = readFileSync(new URL('../src/services/authService.ts', import.meta.url), 'utf8');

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

test('the application keeps small helpers separate from the full ProductCatalog and help articles', () => {
  assert.ok(app.includes("from '@/lib/catalogMoney'"));
  assert.ok(app.includes("from '@/lib/customerHelpNavigation'"));
  assert.equal(app.includes("from '@/components/ProductCatalog'"), false);
  assert.equal(app.includes("from '@/components/MatMoveHelp'"), false);
  assert.ok(catalog.includes("from '@/lib/catalogMoney'"));
  assert.match(money, /export function catalogMoney/);
  assert.match(money, /export function catalogCheckoutAllowed/);
  assert.match(navigation, /export function customerHelpSection/);
});

test('customer public, password recovery, payment and role routes are preserved without passcode reset routes', () => {
  for (const path of ['/auth/callback', '/pay/complete', '/pay/:slug', '/login', '/signup',
    '/forgot-password', '/reset-password', '/select-role', '/onboarding/personal',
    '/onboarding/identity', '/onboarding/documents', '/onboarding/selfie',
    '/onboarding/vehicle', '/onboarding/review', '/onboarding/submitted',
    '/verification', '/customer/*']) {
    assert.ok(app.includes('path="' + path + '"'), 'missing route ' + path);
  }
  assert.ok(app.includes('<CustomerPortal />'));
  assert.equal(app.includes('/forgot-passcode'), false);
  assert.equal(app.includes('/reset-passcode'), false);
});

test('password recovery stays in the Auth flow and no numeric passcode module is imported', () => {
  assert.match(app, /return <PortalContent \/>/);
  assert.match(app, /if \(!session\) \{/);
  assert.match(app, /\/login\?returnTo=customer/);
  assert.match(authPages, /Forgot password\?/);
  assert.doesNotMatch(authPages, /Forgot passcode|forgot-passcode|reset-passcode/);
  assert.match(authService, /resetPassword\(email: string\)/);
  assert.doesNotMatch(authService, /resetPasscode|reset-passcode/);
  assert.doesNotMatch(recovery, /customerPasscode|passcode|Passcode/);
  assert.doesNotMatch(app, /CustomerPasscode|CustomerAppSecurity|customerPasscode|forgot-passcode|reset-passcode/);
});
