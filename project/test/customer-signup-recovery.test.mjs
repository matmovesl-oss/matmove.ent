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
  assert.match(pages, /type="tel" required autoComplete="tel"/);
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


test('duplicate email signup routes back to the existing account without replacing customer security', () => {
  assert.match(auth, /export type CustomerSignupResult/);
  assert.match(auth, /user already registered/i);
  assert.match(auth, /data\.user\.identities/);
  assert.match(auth, /status: 'existing_account'/);
  assert.match(context, /result\.status === 'authenticated'/);
  assert.match(context, /Promise<auth\.CustomerSignupResult>/);
  assert.match(pages, /result\.status === 'existing_account'/);
  assert.match(pages, /Continue to sign in/);
  assert.match(pages, /\/login\?email=/);
  assert.match(pages, /returnToRide/);
  assert.match(pages, /&next=ride/);
  assert.match(pages, /GoogleButton disabled/);
  assert.match(pages, /Forgot passcode\?/);
  assert.match(auth, /signInWithGoogle/);
  assert.match(auth, /resetPasscode/);
  assert.match(app, /path="\/forgot-passcode"/);
  assert.match(app, /path="\/reset-passcode"/);
  assert.match(app, /activePanel === 'appearance'/);
});
