import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [app, rider, merchant, storefront] = await Promise.all([
  readFile(new URL('../src/App.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/pages/RiderDashboard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/pages/MerchantDashboard.tsx', import.meta.url), 'utf8'),
  readFile(new URL('../src/pages/MerchantStorefrontPage.tsx', import.meta.url), 'utf8')
]);

test('public merchant storefront is routable and only published records are loaded', () => {
  assert.match(app, /path="\/shop\/:slug"/);
  assert.match(storefront, /\.eq\('is_published',\s*true\)/);
  assert.match(storefront, /\.eq\('slug',\s*slug\)/);
  assert.match(storefront, /\.is\('deleted_at',\s*null\)/);
  assert.match(storefront, /\.eq\('is_available',\s*true\)/);
});

test('merchant can configure, publish, unpublish and share the public storefront', () => {
  assert.match(merchant, /MerchantStorefrontSettings/);
  assert.match(merchant, /\.from\('merchant_storefronts'\)/);
  assert.match(merchant, /upsert\(payload,\s*\{\s*onConflict:\s*'merchant_id'/);
  assert.match(merchant, /Publish this storefront so customers can view it/);
  assert.match(merchant, /Copy link/);
});

test('Shop products can link to their owning published storefront without exposing profiles', () => {
  assert.match(rider, /\.from\('merchant_storefronts'\)/);
  assert.match(rider, /Visit \{storefront\.display_name\}/);
  assert.match(rider, /\/shop\/\$\{storefront\.slug\}/);
});
