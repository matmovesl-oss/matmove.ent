import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('customer authentication uses password recovery and optional passkeys only', async () => {
  const [auth, app, pages, recovery, recoveryState, supabase, service, profile] = await Promise.all([
    readFile('src/pages/AuthPages.tsx', 'utf8'),
    readFile('src/App.tsx', 'utf8'),
    readFile('src/pages/PasswordPages.tsx', 'utf8'),
    readFile('src/pages/UpdatePassword.tsx', 'utf8'),
    readFile('src/services/authRecoveryState.ts', 'utf8'),
    readFile('src/lib/supabase.ts', 'utf8'),
    readFile('src/services/authService.ts', 'utf8'),
    readFile('src/components/AccountProfile.tsx', 'utf8')
  ]);
  const login = auth.slice(auth.indexOf('export function LoginPage'), auth.indexOf('export function SignupPage'));
  assert.ok(login.includes("navigate('/forgot-password'"));
  assert.doesNotMatch(login, /forgot-passcode|Forgot passcode/i);
  assert.ok(app.includes('path="/forgot-password"') && app.includes('<ForgotPasswordPage />'));
  assert.ok(app.includes('path="/reset-password"'));
  assert.doesNotMatch(app, /forgot-passcode|reset-passcode|CustomerPasscode|CustomerAppSecurity|customerPasscode/i);
  assert.ok(app.includes('return <PortalContent />;'));
  assert.ok(app.includes('<PasskeySecurity key={profile.id} userId={profile.id}/>'));
  assert.doesNotMatch(app, /App passcode|Lock app|deletePin/);
  assert.ok(pages.includes('export function ForgotPasswordPage()'));
  assert.ok(pages.includes('await resetPassword(normalizedEmail)'));
  assert.doesNotMatch(pages, /passcode|resetPasscode/i);
  assert.ok(service.includes("customerAuthRedirect('/auth/callback?type=recovery&next=%2Freset-password')"));
  assert.doesNotMatch(service, /resetPasscode|reset-passcode/i);
  assert.ok(auth.includes("params.get('type') === 'recovery'"));
  assert.ok(auth.includes("requestedNext !== '/reset-password'"));
  assert.ok(auth.includes("navigate('/login?notice=recovery-link-unavailable'"));
  assert.ok(auth.includes('if (recovery) {'));
  assert.ok(auth.includes('supabase.auth.getSession()'));
  assert.ok(auth.includes("event !== 'PASSWORD_RECOVERY'"));
  assert.ok(auth.includes('navigate(destination, { replace: true })'));
  assert.ok(recovery.includes('supabase.auth.updateUser({ password })'));
  assert.ok(recovery.includes('hasVerifiedPasswordRecovery(userId)'));
  assert.doesNotMatch(recovery, /customerPasscode|newPin|passcode/i);
  assert.ok(recoveryState.includes("event === 'PASSWORD_RECOVERY'"));
  assert.ok(supabase.includes('observePasswordRecoveryEvent(event, session?.user.id)'));
  assert.doesNotMatch(profile, /passcode/i);
});

test('legacy app-lock components and helper are removed from the customer bundle', async () => {
  await assert.rejects(readFile('src/components/CustomerPasscode.tsx', 'utf8'), {code:'ENOENT'});
  await assert.rejects(readFile('src/components/CustomerAppSecurity.tsx', 'utf8'), {code:'ENOENT'});
  await assert.rejects(readFile('src/lib/customerPasscode.ts', 'utf8'), {code:'ENOENT'});
  await assert.rejects(readFile('src/lib/portalPrivacy.ts', 'utf8'), {code:'ENOENT'});
});

test('account deletion remains authenticated and review-based without a local PIN prompt', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const start = app.indexOf('const handleDeleteAccount = async () =>');
  const end = app.indexOf('const handleRemoveFromCart', start);
  assert.ok(start >= 0 && end > start);
  const action = app.slice(start, end);
  assert.ok(action.includes('supabase.auth.getSession()'));
  assert.ok(action.includes('session?.user.id!==profile.id'));
  assert.ok(action.includes("supabase.rpc('matmove_customer_request_account_deletion'"));
  assert.doesNotMatch(action, /PIN|pin|customerPasscode|numeric/i);
  assert.ok(app.includes('Confirm deletion request'));
  assert.ok(app.includes('does not immediately erase your account'));
});


test('international phone support is consistent in frontend validation and backend account setup', async () => {
  const { normalizeCustomerPhone } = await import('../shared/customer-access.js');
  for (const [input, expected] of [
    ['+1 (202) 555-0100', '+12025550100'],
    ['+44 20 7946 0958', '+442079460958'],
    ['+233 24 123 4567', '+233241234567'],
    ['+91 98765 43210', '+919876543210'],
    ['+61 2 9374 4000', '+61293744000'],
    ['76 000 000', '+23276000000']
  ]) assert.equal(normalizeCustomerPhone(input), expected);
});
