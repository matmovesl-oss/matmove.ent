import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

const redirect = await read('../src/services/authRedirect.ts');
const authService = await read('../src/services/authService.ts');
const authPages = await read('../src/pages/AuthPages.tsx');
const authContext = await read('../src/context/AuthContext.tsx');
const landingPage = await read('../src/pages/LandingPage.tsx');
const onboardingPages = await read('../src/pages/OnboardingPages.tsx');
const appRoutes = await read('../src/App.tsx');
const { customerRideDestination } = await import('../src/services/rideEntryRouting.js');

test('customer production auth redirects use the MatMove branded domain', () => {
  assert.ok(redirect.includes("const PRODUCTION_APP_ORIGIN = 'https://matmove.space';"));
  assert.ok(redirect.includes("'matmove.space'"));
  assert.ok(redirect.includes("'www.matmove.space'"));
  assert.ok(redirect.includes("'matmoveent.vercel.app'"));
  assert.ok(!redirect.includes("const PRODUCTION_APP_ORIGIN = 'https://matmoveent.vercel.app';"));
});

test('preview and local auth redirects retain their own origin unless an explicit app URL is configured', () => {
  assert.ok(redirect.includes('resolveCustomerAuthOrigin'));
  assert.ok(redirect.includes('configuredOrigin?: string | null'));
  assert.ok(redirect.includes('if (!configured) return currentOrigin'));
  assert.ok(redirect.includes('return candidate.origin'));
  assert.ok(redirect.includes('return new URL(normalized, origin).toString()'));
});

test('signup confirmation and password reset use the shared redirect resolver', () => {
  assert.ok(authService.includes("emailRedirectTo: customerAuthRedirect('/auth/callback')"));
  assert.ok(authService.includes("customerAuthRedirect('/auth/callback?type=recovery&next=%2Freset-password')"));
  assert.doesNotMatch(authService, /resetPasscode|reset-passcode/);
});

test('the callback handles password recovery separately from normal signup confirmation', () => {
  assert.ok(authPages.includes("params.get('type') === 'recovery'"));
  assert.ok(authPages.includes("requestedNext === '/reset-password'"));
  assert.doesNotMatch(authPages, /passcode/i);
  assert.ok(authPages.includes('if (recovery) {'));
  assert.ok(authPages.includes('supabase.auth.getSession()'));
  assert.ok(authPages.includes("event !== 'PASSWORD_RECOVERY'"));
  assert.ok(authPages.includes("const destination = '/reset-password?type=recovery'"));
  assert.ok(authPages.includes('navigate(destination, { replace: true })'));
});

test('signup confirmation explains the automatic callback and never asks for a second sign-in', () => {
  assert.match(authPages, /Open the confirmation link in the newest MatMove email/);
  assert.match(authPages, /return you to MatMove automatically/);
  assert.match(authPages, /No second sign-in is needed/);
  assert.doesNotMatch(authPages, /then return to sign in/);
});

test('unsupported legacy recovery destinations fail closed instead of becoming a password reset', () => {
  assert.ok(authPages.includes("const recoveryType = params.get('type') === 'recovery'"));
  assert.ok(authPages.includes("if (recoveryType && !recovery)"));
  assert.ok(authPages.includes("supabase.auth.signOut({ scope: 'local' })"));
  assert.ok(authPages.includes("This recovery link is no longer supported"));
  assert.ok(authPages.includes("const recovery = requestedNext === '/reset-password'"));
  assert.ok(!authPages.includes("requestedNext === '/reset-passcode'"));
});


test('Book a Ride routes signed-in Rider and Merchant accounts to their ride workspace', () => {
  assert.equal(customerRideDestination({activeRole:'rider',roles:['rider'],user:{phone:'+23276000000'}}), "/customer/rider?section=ride");
  assert.equal(customerRideDestination({activeRole:'merchant',roles:['merchant'],user:{phone:'+23276000000'}}), "/customer/merchant?section=ride");
});

test('Book a Ride never opens the Driver workspace and asks Driver-only or inactive-role users to select Rider access', () => {
  assert.equal(customerRideDestination({activeRole:'driver',roles:['driver','rider'],user:{phone:'+23276000000'}}), "/select-role?next=ride");
  assert.equal(customerRideDestination({activeRole:'driver',roles:['driver'],user:{phone:'+23276000000'}}), "/select-role?next=ride");
  assert.equal(customerRideDestination({activeRole:null,roles:['rider'],user:{phone:'+23276000000'}}), "/select-role?next=ride");
  assert.equal(customerRideDestination({activeRole:'rider',roles:['rider'],user:{phone:''}}), "/select-role?next=ride");
});

test('password, passkey, signup and confirmation handoffs share the role-aware ride destination', () => {
  assert.ok(authContext.includes("requestedRide ? customerRideDestination(current) : customerPath(current)"));
  assert.ok(authPages.includes("requestedRide ? customerRideDestination(current) : customerPath(current)"));
  assert.ok(landingPage.includes("session ? customerRideDestination(session) : '/login?next=ride'"));
});

test('Driver-to-Rider booking handoff preserves vehicle choice and activates Rider services explicitly', () => {
  assert.ok(landingPage.includes("sessionStorage.setItem('matmove:requested-vehicle-type',vehicle)"));
  assert.ok(onboardingPages.includes("const returnToRide = new URLSearchParams(location.search).get('next') === 'ride'"));
  assert.ok(onboardingPages.includes("setSelected(returnToRide ? 'rider'"));
  assert.ok(onboardingPages.includes("setActiveRole('rider')"));
  assert.ok(onboardingPages.includes("proceed(returnToRide && selected === 'rider')"));
  assert.ok(onboardingPages.includes("returnToRide && selected === 'rider' ? (alreadyLinked ?"));
  assert.ok(onboardingPages.includes("navigate('/customer/rider?section=ride'"));
  assert.ok(appRoutes.includes("const rideIntent = new URLSearchParams(location.search).get('next') === 'ride'"));
  assert.ok(appRoutes.includes("session.kycStatus === 'approved' && !rideIntent"));
});
