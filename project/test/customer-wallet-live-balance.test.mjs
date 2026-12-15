import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const walletCards = readFileSync(new URL('../src/components/WalletCards.tsx', import.meta.url), 'utf8');
const rider = readFileSync(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8');
const merchant = readFileSync(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8');
const driver = readFileSync(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8');
const portal = readFileSync(new URL('../src/components/PortalHome.tsx', import.meta.url), 'utf8');

test('wallet refresh control stays static and does not animate or block on background refreshes', () => {
  assert.match(walletCards, /aria-label=\{'Refresh ' \+ currency \+ ' balance'\}/);
  assert.match(walletCards, /onClick=\{\(\) => void refresh\(\)\}/);
  assert.match(walletCards, /<RefreshCw size=\{17\}\/>/);
  assert.doesNotMatch(walletCards, /animate-spin/);
  assert.doesNotMatch(walletCards, /disabled=\{refreshing\}/);
  assert.doesNotMatch(walletCards, /refreshing: boolean/);
});

test('riders receive realtime wallet row updates with a visible-page fallback poll', () => {
  assert.match(rider, /channel\('rider-wallet-balance:' \+ profile\.id\)/);
  assert.match(rider, /table: 'wallets'/);
  assert.match(rider, /filter: 'user_id=eq\.' \+ profile\.id/);
  assert.match(rider, /window\.setInterval\(refresh, 30_000\)/);
  assert.match(rider, /visibilitychange/);
  assert.match(rider, /window\.addEventListener\('focus', refresh\)/);
  assert.match(rider, /window\.addEventListener\('online', refresh\)/);
  assert.match(rider, /supabase\.removeChannel\(channel\)/);
});

test('all customer roles refresh their provider-backed balance after wallet row events and resume', () => {
  for (const [name, source] of [['Rider', rider], ['Merchant', merchant], ['Driver', driver]]) {
    assert.match(source, /walletFetch\('\/api\/get-live-wallet', \{\}\)/, name + ' must use the server wallet balance endpoint');
    assert.match(source, /balanceBusy\.current/, name + ' must guard overlapping balance reads');
    assert.match(source, /table: 'wallets'/, name + ' must subscribe to wallet row updates');
    assert.match(source, /window\.setInterval\(refresh, 30_000\)/, name + ' must retain a recovery poll');
    assert.match(source, /window\.addEventListener\('focus', refresh\)/, name + ' must refresh when the app regains focus');
    assert.match(source, /window\.addEventListener\('online', refresh\)/, name + ' must refresh when connectivity returns');
  }
});

test('wallet pages no longer drive a perpetual refresh spinner from automatic polling', () => {
  for (const [name, source] of [['Rider', rider], ['Merchant', merchant], ['Driver', driver], ['PortalHome', portal]]) {
    assert.doesNotMatch(source, /isRefreshing/ , name + ' should not animate the refresh control during automatic balance sync');
    assert.doesNotMatch(source, /refreshing=\{/ , name + ' should not pass spinner state into the shared wallet cards');
  }
});


test('shared PortalHome wallet refresh stays static and follows live wallet updates', () => {
  assert.doesNotMatch(portal, /isRefreshing/);
  assert.doesNotMatch(portal, /refreshing=\{/);
  assert.match(portal, /channel\('portal-rider-wallet-balance:' \+ profile\.id\)/);
  assert.match(portal, /filter: 'user_id=eq\.' \+ profile\.id/);
  assert.match(portal, /table: 'wallets'/);
  assert.match(portal, /window\.setInterval\(refresh, 30_000\)/);
  assert.match(portal, /window\.addEventListener\('focus', refresh\)/);
  assert.match(portal, /window\.addEventListener\('online', refresh\)/);
  assert.match(portal, /supabase\.removeChannel\(channel\)/);
  assert.ok(portal.includes('table: \'wallets\', filter: `user_id=eq.${uid}`'));
});
