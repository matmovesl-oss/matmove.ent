import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('password recovery remains available without a separate customer passcode recovery flow', async () => {
  const [login, app, pages, screen, service] = await Promise.all([
    readFile('src/pages/AuthPages.tsx', 'utf8'),
    readFile('src/App.tsx', 'utf8'),
    readFile('src/pages/PasswordPages.tsx', 'utf8'),
    readFile('src/pages/UpdatePassword.tsx', 'utf8'),
    readFile('src/services/authService.ts', 'utf8'),
  ]);

  assert.match(login, /navigate\('\/forgot-password'/);
  assert.doesNotMatch(login, /forgot-passcode|Forgot passcode/i);
  assert.ok(app.includes('path="/forgot-password"'));
  assert.ok(app.includes('path="/reset-password"'));
  assert.ok(!app.includes('forgot-passcode'));
  assert.ok(!app.includes('reset-passcode'));
  assert.match(pages, /export function ForgotPasswordPage\(\)/);
  assert.doesNotMatch(pages, /ForgotPasscode|passcode|Passcode/i);
  assert.match(screen, /supabase\.auth\.updateUser\(\{ password \}\)/);
  assert.doesNotMatch(screen, /customerPasscode|passcode|Passcode/i);
  assert.doesNotMatch(service, /resetPasscode|reset-passcode/);
});
