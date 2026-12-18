import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const riderFile = new URL('../src/pages/RiderDashboard.tsx', import.meta.url);
const driverFile = new URL('../src/pages/DriverDashboard.tsx', import.meta.url);
const merchantFile = new URL('../src/pages/MerchantDashboard.tsx', import.meta.url);

test('rider account transfer cannot default a missing Monime status to completed', async () => {
  const code = await readFile(riderFile, 'utf8');
  assert.match(code, /data\?\.status \|\| data\?\.data\?\.status \|\| 'unknown'/);
  assert.match(code, /status === 'unknown' \|\| status === 'review_required'/);
  assert.match(code, /Transfer status could not be verified\. Do not submit another transfer\./);
  assert.doesNotMatch(code, /data\?\.data\?\.status \|\| 'completed'/);
});

test('driver and merchant account transfers only display completed when provider status is completed', async () => {
  const [driver, merchant] = await Promise.all([
    readFile(driverFile, 'utf8'),
    readFile(merchantFile, 'utf8')
  ]);
  assert.match(driver, /status === 'completed' \? 'Transfer completed successfully\.'/);
  assert.match(merchant, /status === 'completed' \? 'Transfer completed\.'/);
  assert.doesNotMatch(driver, /\|\| 'completed'/);
  assert.doesNotMatch(merchant, /\|\| 'completed'/);
});

test('recipient transfer permission checks load only the fields required for authorisation', async () => {
  const route = await readFile(new URL('../api/create-monime-transfer.js', import.meta.url), 'utf8');
  assert.match(route, /from\('profiles'\)\.select\('id,role,kyc_status,is_wallet_frozen'\)/);
  assert.match(route, /from\('wallets'\)\s*\.select\('id,user_id,currency,monime_account_id,metadata'\)/);
  assert.match(route, /from\('wallets'\)\.select\('is_frozen'\)/);
  assert.match(route, /from\('user_roles'\)\.select\('role'\)/);
  assert.doesNotMatch(route, /from\('profiles'\)\.select\('\*'\)/);
});

test('shared wallet authorization loads only the profile fields required by protected handlers', async () => {
  const security = await readFile(new URL('../server/wallet-security.js', import.meta.url), 'utf8');
  assert.match(security, /\.from\('profiles'\)[\s\S]{0,220}?\.select\('id,role,kyc_status,is_wallet_frozen,full_name,first_name,last_name,phone,phone_number,business_name,vehicle_type'\)/);
  assert.doesNotMatch(security, /\.from\('profiles'\)[\s\S]{0,220}?\.select\('\*'\)/);
});
