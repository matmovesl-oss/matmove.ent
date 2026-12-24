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


test('merchant product categories use the shared approved taxonomy and appear on Shop and public storefront cards', async () => {
  const catalog = await readFile('src/components/ProductCatalog.tsx', 'utf8');
  const onboarding = await readFile('src/pages/OnboardingPages.tsx', 'utf8');
  const rider = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  const storefront = await readFile('src/pages/MerchantStorefrontPage.tsx', 'utf8');
  const taxonomy = await readFile('src/lib/merchantBusinessCategories.ts', 'utf8');
  const migration = await readFile('supabase/migrations/20261224021500_matmove_product_catalog_categories_v1.sql', 'utf8');

  assert.match(onboarding, /from ['"]@\/lib\/merchantBusinessCategories['"]/);
  assert.match(catalog, /from ['"]@\/lib\/merchantBusinessCategories['"]/);
  assert.match(catalog, /matmove_catalog_merchant_business_category/);
  assert.match(catalog, /p_category:draft\.category/);
  assert.match(catalog, /p_subcategory:draft\.subcategory/);
  assert.match(catalog, /Product category/);
  assert.match(catalog, /Product subcategory/);
  assert.match(taxonomy, /'Food & Groceries'/);
  assert.match(taxonomy, /'Health & Pharmacy'/);
  assert.match(migration, /matmove_catalog_valid_tag/);
  assert.match(migration, /matmove_catalog_merchant_business_category/);
  assert.match(rider, /product\.category/);
  assert.match(rider, /selectedProduct\.subcategory/);
  assert.match(storefront, /category,subcategory,subcategory_other/);
  assert.match(storefront, /product\.category/);
});



test('Shop discovery searches products and published merchants, ranks declared delivery coverage first and falls back to saved city', async () => {
  const rider = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  const start = rider.indexOf('const fetchShopProducts = useCallback');
  const end = rider.indexOf('const openProductDetails', start);
  assert.ok(start >= 0 && end > start, 'Shop catalogue loading and discovery should be present');
  const loader = rider.slice(start, end);

  assert.match(loader, /from\('products'\)\.select\('\*'\)/);
  assert.match(loader, /\.eq\('is_available', true\)/);
  assert.match(loader, /\.is\('deleted_at', null\)/);
  assert.match(loader, /\.select\('merchant_id,slug,display_name,description,location_label,latitude,longitude,delivery_enabled,delivery_radius_km'\)/);
  assert.match(loader, /\.eq\('is_published', true\)/);
  assert.match(rider, /aria-label="Search products or merchants"/);
  assert.match(rider, /placeholder="Search products or merchants"/);
  assert.match(rider, /product\.name, product\.description, product\.category, product\.subcategory/);
  assert.match(rider, /storefront\?\.display_name, storefront\?\.description/);
  assert.match(rider, /storefront\?\.location_label/);
  assert.match(rider, /selectedShopCategory && product\.category !== selectedShopCategory/);
  assert.match(rider, /Object\.keys\(MERCHANT_BUSINESS_CATEGORIES\)/);
  assert.match(rider, /const customerArea = typeof profile\.city === 'string'/);
  assert.match(rider, /normalizeShopText\(storefront\?\.location_label\)/);
  assert.match(rider, /Saved area: \{customerArea\}/);
  assert.match(rider, /compareStorefronts/);
  assert.match(rider, /Matching merchants/);
  assert.match(rider, /published storefront/i);
  assert.doesNotMatch(loader, /profiles!/, 'merchant search must not expose private profile data');
});

test('Shop location is session-only and real delivery coverage is ranked ahead of city fallback', async () => {
  const rider = await readFile('src/pages/RiderDashboard.tsx', 'utf8');
  assert.match(rider, /navigator\.geolocation\.getCurrentPosition/);
  assert.match(rider, /setCustomerCoordinates\(\{ latitude, longitude \}\)/);
  assert.match(rider, /shopDistanceKm/);
  assert.match(rider, /storefront\?\.delivery_enabled !== true/);
  assert.match(rider, /distance <= radius/);
  assert.match(rider, /Your device location is not saved/);
  assert.match(rider, /Delivery not enabled/);
  assert.match(rider, /\.sort\(compareStorefronts\)/);
});

test('merchant delivery service area requires a business pin and a bounded radius', async () => {
  const merchant = await readFile('src/pages/MerchantDashboard.tsx', 'utf8');
  const migration = await readFile('supabase/migrations/20261224052000_matmove_merchant_delivery_service_area_v1.sql', 'utf8');
  assert.match(merchant, /delivery_enabled: deliveryEnabled/);
  assert.match(merchant, /delivery_radius_km: radius/);
  assert.match(merchant, /deliveryEnabled && \(latitude === null \|\| longitude === null\)/);
  assert.match(merchant, /between 0\.5 km and 50 km/);
  assert.match(merchant, /Use this device’s location/);
  assert.match(migration, /delivery_enabled boolean not null default false/);
  assert.match(migration, /latitude between -90 and 90/);
  assert.match(migration, /longitude between -180 and 180/);
  assert.match(migration, /delivery_radius_km between 0\.50 and 50\.00/);
  assert.match(migration, /delivery_enabled is false/);
});
