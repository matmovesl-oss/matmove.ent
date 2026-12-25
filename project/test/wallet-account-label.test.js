import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { customerCapabilities } from '../shared/customer-access.js';
import { monimeWalletDisplayName, monimeWalletMetadata } from '../server/create-wallet.js';

test('Monime account label includes the verified MatMove user name, every service role and currency', () => {
  assert.equal(
    monimeWalletDisplayName({ full_name: 'Musa Kamara', roles: ['rider', 'driver'] }, 'SLE'),
    'Musa Kamara · Rider/Driver · SLE'
  );
  assert.equal(
    monimeWalletDisplayName({ first_name: 'Aminata', last_name: 'Sesay', role: 'merchant' }, 'USD'),
    'Aminata Sesay · Merchant · USD'
  );
});

test('Monime account label stays within the provider 100-character name limit', () => {
  const name = monimeWalletDisplayName({ full_name: 'A'.repeat(200), roles: ['rider', 'driver', 'merchant'] }, 'SLE');
  assert.ok(name.length <= 100);
  assert.match(name, /Rider\/Driver\/Merchant · SLE$/);
});

test('Monime account label fails closed when no verified MatMove role is present', () => {
  assert.throws(() => monimeWalletDisplayName({ full_name: 'Musa Kamara', roles: ['admin'] }, 'SLE'), /verified MatMove customer role/);
});


test('Monime account label falls back to the MatMove username when a full name is unavailable', () => {
  assert.equal(
    monimeWalletDisplayName({ username: 'sahr_driver', role: 'driver' }, 'SLE'),
    'MatMove User · @sahr_driver · Driver · SLE'
  );
});

test('wallet refresh label reconciliation repairs every linked currency account without blocking access', async () => {
  const { syncMonimeWalletLabels } = await import('../server/create-wallet.js');
  const seen = [];
  const result = await syncMonimeWalletLabels({
    profile: { full_name: 'Musa Kamara', username: 'musa_k', role: 'driver', roles: ['driver'] },
    wallets: [
      { currency: 'SLE', monime_account_id: 'fac-sle' },
      { currency: 'USD', monime_account_id: 'fac-usd' }
    ]
  }, {
    verify: async (_db, wallet) => ({ id: wallet.monime_account_id, currency: wallet.currency }),
    label: async (account, profile, currency) => {
      seen.push({ id: account.id, name: monimeWalletDisplayName(profile, currency) });
      return { account, pending: false };
    }
  });
  assert.deepEqual(seen, [
    { id: 'fac-sle', name: 'Musa Kamara · @musa_k · Driver · SLE' },
    { id: 'fac-usd', name: 'Musa Kamara · @musa_k · Driver · USD' }
  ]);
  assert.deepEqual(result, { labelsUpdated: 2, pending: [] });
});


test('wallet provisioning eligibility keeps riders available and gates unapproved driver and merchant accounts', () => {
  const rider = customerCapabilities({ role: 'rider', kyc_status: 'not_started' }, []);
  assert.equal(rider.create, true);
  assert.equal(rider.load, true);

  for (const role of ['driver', 'merchant']) {
    const pending = customerCapabilities({ role, kyc_status: 'submitted' }, []);
    const approved = customerCapabilities({ role, kyc_status: 'approved' }, []);
    assert.equal(pending.create, false);
    assert.equal(pending.load, false);
    assert.equal(approved.create, true);
    assert.equal(approved.load, true);
  }

  const frozen = customerCapabilities({ role: 'rider', kyc_status: 'approved' }, [{ is_frozen: true }]);
  assert.equal(frozen.create, false);
  assert.equal(frozen.load, false);
});

test('all customer dashboards automatically provision eligible USD wallets and validate the returned FAC currency', async () => {
  for (const role of ['Rider', 'Driver', 'Merchant']) {
    const source = await readFile(new URL(`../src/pages/${role}Dashboard.tsx`, import.meta.url), 'utf8');
    assert.match(source, /const hasUsdAccount = \/\^fac-/);
    assert.match(source, /walletsLoaded &&[\s\S]{0,140}!hasUsdAccount/);
    assert.match(source, /walletFetch\('\/api\/create-usd-wallet'/);
    assert.match(source, /data\?\.wallet\?\.currency !== 'USD'/);
    assert.match(source, /finish\(\);/);
  }
});


test('missing currency wallet rows are prepared with their ledger accounts before Monime linking', async () => {
  const source = await readFile(new URL('../server/create-wallet.js', import.meta.url), 'utf8');
  assert.match(source, /if \(!existing\)[\s\S]{0,500}db\.rpc\('ensure_matmove_wallets'/);
  assert.match(source, /\.from\('wallets'\)[\s\S]{0,180}\.eq\('user_id', user\.id\)[\s\S]{0,100}\.eq\('currency', currency\)/);
  assert.match(source, /Wallet records could not be prepared/);
});


test('wallet IDs stay hidden on wallet cards and appear only in the matching Wallet Details sheet', async () => {
  const source = await readFile(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
  assert.match(source, /function verifiedAccountId\(wallet: any\)/);
  assert.match(source, /setDetailsCurrency\(currency\)/);
  assert.match(source, /id="mm-wallet-details-dialog"/);
  assert.match(source, /aria-labelledby="mm-wallet-details-title"/);
  assert.match(source, /\{detailsCurrency\} account details/);
  assert.match(source, /aria-label=\{detailsCurrency \+ ' account ID'\}/);
  assert.match(source, /Copy account ID/);
  assert.match(source, /setCopiedCurrency\(null\), 1200/);
  assert.match(source, /disabled=\{!detailId\}/);
  assert.match(source, /Clipboard unavailable/);
  assert.doesNotMatch(source, /SLE and USD account IDs|\{currency\} account ID/);
});

test('USD account creation reuses the authenticated wallet creation function through a Vercel alias', async () => {
  const endpoint = await readFile(new URL('../api/create-monime-wallet.js', import.meta.url), 'utf8');
  const vercel = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const service = await readFile(new URL('../server/create-wallet.js', import.meta.url), 'utf8');
  assert.match(endpoint, /protectedWallet\(\s*'create'/);
  assert.match(endpoint, /req\.query\?\.currency === 'USD'/);
  assert.match(endpoint, /createWallet\(req, res, currency\)/);
  const usdRoute = vercel.routes.find(route => route.src && route.dest && route.src.startsWith('/api/create-usd-wallet/'));
  assert.ok(usdRoute);
  assert.equal(usdRoute.dest, '/api/create-monime-wallet?currency=USD');
  assert.match(service, /assertMonimeEnvironment\(\)/);
  assert.ok(service.includes(String.fromCharCode(96) + 'usd_${user.id}' + String.fromCharCode(96)));
  assert.ok(service.includes(String.fromCharCode(96) + 'wallet-${user.id}-${currency}' + String.fromCharCode(96)));
  assert.match(service, /matches\.length > 1[\s\S]{0,100}Wallet reference is duplicated/);
  assert.match(service, /found\s*\|\|\s*await monime\(/);
});

test('Monime account metadata includes MatMove user identity, verified roles and currency', () => {
  assert.deepEqual(
    monimeWalletMetadata({ id: 'user-123', roles: ['driver', 'rider'] }, 'SLE'),
    {
      matmove_platform: 'matmove',
      matmove_user_id: 'user-123',
      matmove_role: 'driver,rider',
      matmove_currency: 'SLE'
    }
  );
  assert.deepEqual(
    monimeWalletMetadata({ id: 'user-456', role: 'merchant', username: 'aminata_s' }, 'USD'),
    {
      matmove_platform: 'matmove',
      matmove_user_id: 'user-456',
      matmove_role: 'merchant',
      matmove_currency: 'USD',
      matmove_username: 'aminata_s'
    }
  );
});

test('Monime wallet metadata refuses an invented username and requires an authenticated identity', () => {
  const metadata = monimeWalletMetadata({ id: 'user-789', role: 'rider', email: 'musa@example.com' }, 'USD');
  assert.equal(Object.hasOwn(metadata, 'matmove_username'), false);
  assert.throws(() => monimeWalletMetadata({ role: 'rider' }, 'USD'), /verified MatMove customer identity/);
  assert.throws(() => monimeWalletMetadata({ id: 'user-789', role: 'admin' }, 'USD'), /verified MatMove customer role/);
});

test('Monime wallet create and repair requests attach metadata and preserve existing provider metadata', async () => {
  const source = await readFile(new URL('../server/create-wallet.js', import.meta.url), 'utf8');
  assert.match(source, /metadata:\s*monimeWalletMetadata\(req\.matmove\.profile, currency\)/);
  assert.match(source, /\.\.\.\(account\?\.metadata[\s\S]{0,180}\.\.\.monimeWalletMetadata\(profile, currency\)/);
  assert.match(source, /body: JSON\.stringify\(\{ name, metadata \}\)/);
  assert.match(source, /Object\.entries\(metadata\)\.every/);
});

test('wallet authorization forwards only an Auth-supplied username metadata field', async () => {
  const source = await readFile(new URL('../server/wallet-security.js', import.meta.url), 'utf8');
  assert.match(source, /username:\s*String\(user\.user_metadata\?\.username \|\| user\.user_metadata\?\.user_name \|\| ''\)/);
  assert.match(source, /if\(!assignedRoles\.includes\(role\)\)assignedRoles\.push\(role\)/);
  assert.doesNotMatch(source, /username:[\s\S]{0,100}user\.email/);
});
