import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('rider Shop uses the persisted cart and reports products already added', async () => {
  const source = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  const start = source.indexOf('function RiderShop(');
  const end = source.indexOf('function RiderTrips(', start);
  assert.ok(start >= 0 && end > start);
  const shop = source.slice(start, end);

  assert.match(shop, /product:products!cart_items_product_id_fkey/);
  assert.match(shop, /\.eq\('rider_id', profile\.id\)/);
  assert.match(shop, /cartProductIds\.has\(product\.id\)/);
  assert.match(shop, /Already added/);
  assert.match(shop, /error\?\.code === '23505'/);
  assert.match(shop, /setCartNotice\(product\.name \+ ' is already in your cart\.'/);
  assert.match(shop, /setCartNotice\(product\.name \+ ' added to your cart\.'/);
});

test('cart screen displays product photos, quantity controls and merchant-scoped order review', async () => {
  const source = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  const shop = source.slice(source.indexOf('function RiderShop('), source.indexOf('function RiderTrips('));
  assert.match(shop, /catalogPhotos\(product\)\[0\]/);
  assert.match(shop, /Your Cart/);
  assert.match(shop, /changeCartQuantity/);
  assert.match(shop, /removeCartItem/);
  assert.match(shop, /Review order/);
  assert.match(shop, /key=\{JSON\.stringify\(selectedProduct \?/);
  assert.match(shop, /group\.filter\(item => item\.product && !item\.product\.deleted_at && catalogCheckoutAllowed\(item\.product\)\)/);
  assert.match(shop, /items=\{selectedProduct \? \[\{ productId: selectedProduct\.id, quantity: orderQty \}\] : checkoutItems\}/);
  assert.match(shop, /handleCheckoutPaid/);
});

test('product preview actions are placed after the readable description and hide the app navigation', async () => {
  const source = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  const css = await readFile('src/index.css', 'utf8');
  const shop = source.slice(source.indexOf('function RiderShop('), source.indexOf('function RiderTrips('));
  const description = shop.indexOf('About this product');
  const actions = shop.indexOf('className="mm-shop-detail-actions');
  assert.ok(description >= 0 && actions > description, 'product actions must follow the description in document order');
  assert.match(css, /\.mm-shop-detail-actions\s*\{[^}]*position:\s*static\s*!important/s);
  assert.match(css, /\.portal-shell:has\(\.mm-shop-detail\) \.mm-portal-nav/);
  assert.match(css, /\.portal-shell:has\(\.mm-shop-cart\) \.mm-portal-nav/);
  assert.match(css, /\.mm-shop-cart\s*\{[^}]*position:\s*fixed/s);
});

test('cart database migration enforces one rider/product row without discarding quantities', async () => {
  const migration = await readFile('supabase/migrations/20261215133825_matmove_rider_cart_unique_product_v1.sql', 'utf8');
  assert.match(migration, /sum\(quantity::bigint\) over \(partition by rider_id, product_id\)/i);
  assert.match(migration, /delete from public\.cart_items/i);
  assert.match(migration, /cart_items_rider_product_key/);
  assert.match(migration, /unique index/i);
  assert.match(migration, /quantity > 0/i);
});
