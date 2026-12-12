import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const component = await readFile(
  new URL('../src/components/WalletCards.tsx', import.meta.url),
  'utf8'
);

test('shared wallet cards display both SLE and USD account IDs together', () => {
  assert.ok(component.includes("(['SLE', 'USD'] as const).map(currency"));
  assert.ok(component.includes('SLE and USD account IDs'));
  assert.ok(component.includes('wallet?.monime_account_id || wallet?.metadata?.monime_account_id'));
  assert.ok(component.includes('Wallet setup pending'));
});

test('SLE and USD account IDs have distinct copy actions with brief success feedback', () => {
  assert.ok(component.includes('Copy ${currency} account ID'));
  assert.ok(component.includes('Copy ${currency}'));
  assert.ok(component.includes('setCopiedCurrency(null), 1000'));
  assert.ok(!component.includes('selectedAccount'));
  assert.ok(!component.includes('wallet-id-title'));
});

test('wallet account copy actions validate FAC account IDs before enabling copy', () => {
  assert.ok(component.includes('/^fac-[A-Za-z0-9_-]+$/i.test(rawId.trim())'));
  assert.ok(component.includes('disabled={!id}'));
});
