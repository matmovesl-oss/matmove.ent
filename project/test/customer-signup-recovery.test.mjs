import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const pages = await readFile(new URL('../src/pages/AuthPages.tsx', import.meta.url), 'utf8');
const auth = await readFile(new URL('../src/services/authService.ts', import.meta.url), 'utf8');
const landing = await readFile(new URL('../src/pages/LandingPage.tsx', import.meta.url), 'utf8');
const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');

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
