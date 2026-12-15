import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('rider marketplace reads merchant WhatsApp from the product row without an invalid profiles embed', async () => {
  const source = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  const start = source.indexOf('const fetchShopProducts = useCallback');
  const end = source.indexOf('const handleAddToCart', start);
  assert.ok(start >= 0 && end > start, 'shop catalog loader should be present');
  const loader = source.slice(start, end);

  assert.match(loader, /from\('products'\)\.select\('\*'\)/);
  assert.match(loader, /Array\.isArray\(result\.data\)/);
  assert.match(loader, /setProducts\(result\.data\)/);
  assert.doesNotMatch(loader, /merchant:merchant_id\([^)]*whatsapp_number/i);
  assert.doesNotMatch(loader, /profiles!.*whatsapp_number/i);
  assert.doesNotMatch(loader, /if \(result\.error\).*select\('\*'\)/s, 'the obsolete invalid embedded lookup must not be retried');
});


test('rider marketplace opens a full product preview before ordering and keeps cart checkout actions on the detail page', async () => {
  const rider = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  const gallery = await readFile('src/components/ProductCatalog.tsx', 'utf8');
  assert.match(rider, /const \[productDetailOpen, setProductDetailOpen\] = useState\(false\)/);
  assert.match(rider, /function RiderShop/);
  assert.ok(rider.includes("Product details for ' + selectedProduct.name"));
  assert.match(rider, /Back to all products/);
  assert.match(rider, /Product details/);
  assert.match(await readFile('src/index.css', 'utf8'), /\.mm-shop-detail\s*\{\s*position: fixed/);
  assert.match(rider, /About this product/);
  assert.match(rider, /Add to cart/);
  assert.match(rider, /Order now/);
  assert.match(rider, /<ProductGallery product=\{selectedProduct\} size="detail"\/>/);
  assert.match(rider, /onClick=\{\(\) => openProductDetails\(product\)\}/);
  assert.match(gallery, /onOpen\?:\(\)=>void/);
  assert.match(gallery, /size\?:'card'\|'detail'/);
  assert.match(gallery, /View \$\{product\.name\} details and photos/);
});
