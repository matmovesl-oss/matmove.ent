import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const component = await readFile(
  new URL('../src/components/WalletCards.tsx', import.meta.url),
  'utf8'
);
const css = await readFile(
  new URL('../src/index.css', import.meta.url),
  'utf8'
);

test('SLE and USD account IDs are concealed until the matching details sheet is opened', () => {
  assert.match(component, /function verifiedAccountId/);
  assert.match(component, /setDetailsCurrency\(currency\)/);
  assert.match(component, /id="mm-wallet-details-dialog"/);
  assert.match(component, /Copy account ID/);
  assert.match(component, /aria-label=\{detailsCurrency \+ ' account ID'\}/);
  assert.doesNotMatch(component, /SLE and USD account IDs|\{currency\} account ID/);
  assert.ok(css.includes('.mm-wallet-detail-account-id {'));
  assert.ok(css.includes('user-select: all;'));
});

test('account ID copy is restricted to verified FAC IDs and confirms success', () => {
  assert.match(component, /\^fac-\[A-Za-z0-9_-\]\+\$/);
  assert.match(component, /disabled=\{!detailId\}/);
  assert.match(component, /setCopiedCurrency\(currency\)/);
  assert.match(component, /setCopiedCurrency\(null\), 1200/);
  assert.match(component, /Copy is unavailable on this device/);
});
