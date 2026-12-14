import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

const redirect = await read('../src/services/authRedirect.ts');
const authService = await read('../src/services/authService.ts');
const authPages = await read('../src/pages/AuthPages.tsx');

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
  assert.ok(!authPages.includes("requestedNext === '/reset-passcode'"));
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
  assert.match(authPages, /const recoveryType = params\.get\('type'\) === 'recovery'/);
  assert.match(authPages, /if \(recoveryType && !recovery\)/);
  assert.match(authPages, /supabase\.auth\.signOut\(\{ scope: 'local' \}\)/);
  assert.match(authPages, /This recovery link is no longer supported/);
  assert.match(authPages, /const recovery = requestedNext === '\/reset-password'/);
  assert.doesNotMatch(authPages, /requestedNext === '\/reset-passcode'/);
});
