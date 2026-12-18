import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const pages = await readFile(new URL('../src/pages/AuthPages.tsx', import.meta.url), 'utf8');
const auth = await readFile(new URL('../src/services/authService.ts', import.meta.url), 'utf8');
const landing = await readFile(new URL('../src/pages/LandingPage.tsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
const context = await readFile(new URL('../src/context/AuthContext.tsx', import.meta.url), 'utf8');

test('landing page account actions reach the real signup route', () => {
  assert.match(landing, /navigate\('\/signup'\)/);
  assert.match(app, /path="\/signup"\s+element=\{<SignupPage\s*\/>\}/);
});

test('email signup validates the required identity fields before submission', () => {
  const signup = pages.slice(pages.indexOf('export function SignupPage()'));
  assert.match(signup, /type="email" required autoComplete="email"/);
  assert.match(pages, /InternationalPhoneInput/);
  assert.match(pages, /if \(!email \|\| !phone \|\| !password\)/);
  assert.match(pages, /minLength=\{8\} autoComplete="new-password"/);
  assert.match(pages, /Passwords do not match/);
});

test('unconfirmed registrations can request a fresh Supabase signup confirmation', () => {
  assert.match(auth, /export async function resendSignupConfirmation/);
  assert.match(auth, /supabase\.auth\.resend\(/);
  assert.match(auth, /type: 'signup'/);
  assert.match(auth, /customerAuthRedirect\('\/auth\/callback'\)/);
  assert.match(pages, /Resend confirmation email/);
  assert.match(pages, /resendSignupConfirmation\(email\)/);
});

test('expired confirmation callback gives users a route back to resend recovery', () => {
  assert.match(pages, /Resend confirmation from sign-up/);
  assert.match(pages, /navigate\('\/signup', \{replace:true\}\)/);
});



test('duplicate email signup returns the customer to the existing account without creating another profile', () => {
  assert.match(auth, /export type CustomerSignupResult/);
  assert.match(auth, /user already registered/i);
  assert.match(auth, /data\.user\.identities/);
  assert.match(auth, /status: 'existing_account'/);
  assert.match(context, /result\.status === 'authenticated'/);
  assert.match(context, /Promise<auth\.CustomerSignupResult>/);
  assert.match(pages, /result\.status === 'existing_account'/);
  assert.match(pages, /Continue to sign in/);
  assert.match(pages, /\/login\?email=/);
  assert.match(pages, /notice=existing-account/);
  assert.match(pages, /returnToRide/);
  assert.match(pages, /Reset password/);
  assert.match(auth, /signInWithGoogle/);
});

test('the sign-in form pre-fills the duplicate account email and keeps password recovery', () => {
  assert.match(pages, /new URLSearchParams\(location\.search\)\.get\('email'\)/);
  assert.match(pages, /existingAccountNotice/);
  assert.match(pages, /Forgot password\?/);
  assert.match(pages, /signInWithGoogle/);
  assert.doesNotMatch(pages, /Forgot passcode\?/);
  assert.doesNotMatch(app, /forgot-passcode|reset-passcode/);
  assert.doesNotMatch(auth, /resetPasscode/);
});
