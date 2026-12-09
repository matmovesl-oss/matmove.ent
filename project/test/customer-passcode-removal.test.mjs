import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('customer portal has no app lock gate, app-lock settings or passcode recovery route', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  assert.ok(app.includes('return <PortalContent />;'));
  assert.doesNotMatch(app, /CustomerPasscode|CustomerAppSecurity|customerPasscode|ForgotPasscodePage|reset-passcode|forgot-passcode/);
  assert.doesNotMatch(app, /Lock app|App passcode|Enter your [0-9].*digit passcode/i);
  assert.ok(app.includes('<PasskeySecurity key={profile.id} userId={profile.id}/>'));
});

test('password recovery remains separate from signup confirmation and old unsupported links are rejected', async () => {
  const auth = await readFile('src/pages/AuthPages.tsx', 'utf8');
  const service = await readFile('src/services/authService.ts', 'utf8');
  const reset = await readFile('src/pages/UpdatePassword.tsx', 'utf8');
  assert.ok(service.includes("emailRedirectTo: customerAuthRedirect('/auth/callback')"));
  assert.ok(service.includes("customerAuthRedirect('/auth/callback?type=recovery&next=%2Freset-password')"));
  assert.doesNotMatch(service, /resetPasscode/);
  assert.ok(auth.includes("requestedNext !== '/reset-password'"));
  assert.ok(auth.includes("navigate('/login?notice=recovery-link-unavailable'"));
  assert.ok(reset.includes("supabase.auth.updateUser({ password })"));
  assert.doesNotMatch(reset, /passcode|newPin|customerPasscode/i);
});

test('legacy app-lock component files are removed from the customer bundle', async () => {
  for (const path of [
    'src/components/CustomerPasscode.tsx',
    'src/components/CustomerAppSecurity.tsx',
    'src/lib/customerPasscode.ts',
    'src/lib/portalPrivacy.ts'
  ]) await assert.rejects(readFile(path, 'utf8'), {code:'ENOENT'});
});

test('international customer numbers keep global E.164 support and Sierra Leone shorthand', async () => {
  const { normalizeCustomerPhone } = await import('../shared/customer-access.js');
  assert.equal(normalizeCustomerPhone('+1 (202) 555-0100'), '+12025550100');
  assert.equal(normalizeCustomerPhone('+44 20 7946 0958'), '+442079460958');
  assert.equal(normalizeCustomerPhone('+233 24 123 4567'), '+233241234567');
  assert.equal(normalizeCustomerPhone('+91 98765 43210'), '+919876543210');
  assert.equal(normalizeCustomerPhone('+61 2 9374 4000'), '+61293744000');
  assert.equal(normalizeCustomerPhone('76 000 000'), '+23276000000');
  assert.throws(() => normalizeCustomerPhone('+123'));
});
