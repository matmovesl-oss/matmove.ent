import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('account deletion confirmation relies on the authenticated customer session, not a numeric app passcode', async () => {
  const source = await readFile('src/App.tsx', 'utf8');
  assert.match(source, /supabase\.auth\.getSession\(\)/);
  assert.match(source, /session\?\.user\.id!==profile\.id/);
  assert.match(source, /matmove_customer_request_account_deletion/);
  assert.match(source, /You must be signed in to your MatMove account/);
  assert.doesNotMatch(source, /deletePin|customerPasscode|Enter your 6–9 digit passcode|Lock app/);
});
