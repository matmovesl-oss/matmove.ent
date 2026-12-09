import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const [service, context, authPages, passwordPages, onboarding] = await Promise.all([
  read('../src/services/authService.ts'),
  read('../src/context/AuthContext.tsx'),
  read('../src/pages/AuthPages.tsx'),
  read('../src/pages/PasswordPages.tsx'),
  read('../src/pages/OnboardingPages.tsx')
]);

test('repeat signup is recognised from Supabase duplicate-account responses without creating a second identity', () => {
  assert.match(service, /Array\.isArray\(data\.user\?\.identities\) && data\.user\.identities\.length === 0/);
  assert.match(service, /user already registered/i);
  assert.match(service, /status: 'existing_account'/);
  assert.match(authPages, /This email may already be linked to a MatMove account/);
  assert.match(authPages, /Your existing account, wallet and saved verification progress remain linked/);
  assert.match(authPages, /Sign in/);
  assert.match(authPages, /Reset password/);
});

test('duplicate-account state is confined to signup and does not leak into the login form', () => {
  const login = authPages.slice(authPages.indexOf('export function LoginPage()'), authPages.indexOf('export function SignupPage()'));
  const signup = authPages.slice(authPages.indexOf('export function SignupPage()'), authPages.indexOf('export function AuthCallbackPage()'));
  assert.doesNotMatch(login, /setExistingAccount|setNotice/);
  assert.match(signup, /setExistingAccount\(false\); setNotice\(''\)/);
});

test('existing-account actions carry the entered email into sign-in and password recovery', () => {
  assert.match(authPages, /\/login\?email=\$\{encodeURIComponent\(email\.trim\(\)\.toLowerCase\(\)\)\}/);
  assert.match(authPages, /\/forgot-password\?email=\$\{encodeURIComponent\(email\.trim\(\)\.toLowerCase\(\)\)\}/);
  assert.match(authPages, /new URLSearchParams\(location\.search\)\.get\('email'\)/);
  assert.match(passwordPages, /new URLSearchParams\(location\.search\)\.get\('email'\)/);
});

test('all successful authentication methods use one server-backed account-resume resolver', () => {
  assert.match(service, /supabase\.rpc\('matmove_customer_kyc_draft', \{p_role: role\}\)/);
  assert.match(service, /record\.updatedAt/);
  assert.match(service, /record\.step/);
  assert.match(service, /allowedSteps = \['personal','identity','documents','selfie','vehicle','review'\]/);
  assert.match(service, /\/onboarding\/\$\{resumeStep\}\?resume=1/);
  assert.match(service, /\/customer\/rider/);
  assert.match(context, /auth\.customerResumePath\(current\)/);
  assert.match(context, /navigate\(await postAuthDestination\(current\)\)/);
  assert.match(context, /customerPostAuthPath/);
  assert.match(authPages, /await customerPostAuthPath\(current\)/);
  assert.match(onboarding, /record\.step/);
  assert.match(onboarding, /matmove_customer_kyc_draft/);
  assert.match(onboarding, /resumeStep/);
});

test('older linked customer roles save a missing international phone before continuing', () => {
  const linkedRoleBranch = onboarding.slice(onboarding.indexOf('if (alreadyLinked)'), onboarding.indexOf('const current = await saveAccount(selected, normalizedPhone)'));
  assert.match(linkedRoleBranch, /if \(!phoneLocked\)/);
  assert.match(linkedRoleBranch, /saveAccount\(selected, normalizedPhone\)/);
  assert.match(linkedRoleBranch, /current\.user\.id!==actor/);
});

test('pending and confirmed signup states are kept separate and resend copy does not claim delivery', () => {
  assert.match(service, /status: 'confirmation_pending'/);
  assert.match(authPages, /Check your inbox and spam folder for the newest MatMove confirmation email/);
  assert.match(authPages, /MatMove has accepted the confirmation request/);
  assert.doesNotMatch(authPages, /A fresh confirmation email has been sent/);
});

test('existing profile and onboarding state are read after authentication, never replaced during account recovery', () => {
  assert.match(service, /matmove_customer_me/);
  assert.match(service, /matmove_customer_kyc_draft/);
  assert.match(service, /return \{\.\.\.customer,activeRole/);
  assert.match(service, /roles: \[\], kycStatus: 'not_started'/);
  assert.match(service, /matmove_save_customer_account/);
  assert.match(context, /setActiveRole/);
});
