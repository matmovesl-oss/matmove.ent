import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');

test('MatMove map foundation uses the self-hosted PMTiles archive and registers the protocol once', async () => {
  const component = await read('../src/components/MatMoveMap.tsx');
  const css = await read('../src/components/MatMoveMap.css');
  const packageJson = JSON.parse(await read('../package.json'));

  assert.match(component, /VITE_MATMOVE_PMTILES_URL/);
  assert.match(component, /setWorkerUrl\(mapLibreWorkerUrl\)/);
  assert.match(component, /maplibre-gl-worker\.mjs\?worker&url/);
  assert.match(component, /new Protocol\(\)/);
  assert.match(component, /maplibregl\.addProtocol\('pmtiles'/);
  assert.match(component, /pmtilesProtocol\.add\(new PMTiles\(url\)\)/);
  assert.match(component, /cooperativeGestures: false/);
  assert.match(component, /touchZoomRotate: true/);
  assert.match(component, /dragPan: true/);
  assert.doesNotMatch(component, /cooperativeGestures: true/);
  assert.match(component, /onMapReady\?: \(map: maplibregl\.Map \| null\) => void/);
  assert.match(component, /onMapReadyRef\.current\?\.\(instance!\)/);
  assert.match(component, /onMapReadyRef\.current\?\.\(null\)/);
  assert.match(component, /showErrorDetails\?: boolean/);
  assert.match(component, /console\.error\('\[MatMoveMap\] MapLibre resource error:/);
  assert.match(component, /Map engine: running/);
  assert.match(component, /Rendered features:/);
  assert.match(component, /Canvas buffer:/);
  assert.match(component, /Canvas display:/);
  assert.match(component, /Canvas CSS:/);
  assert.match(component, /getBoundingClientRect\(\)/);
  assert.match(component, /getComputedStyle\(canvas\)/);
    assert.match(component, /className="relative block h-full min-h-\[220px\] w-full"/);
    assert.doesNotMatch(component, /className="absolute inset-0"/);
    assert.match(css, /\.mm-maplibre > \.maplibregl-map/);
    assert.match(css, /height:\s*100%/);
    assert.match(css, /\.maplibregl-canvas-container\s*\{/);
    assert.match(css, /position:\s*absolute\s*!important/);
  assert.match(component, /instance\.on\('idle', updateSnapshot\)/);
  assert.ok(!component.includes('if (!live || instance?.loaded()) return'), 'Post-load resource errors must not be discarded');
  assert.match(component, /Technical diagnostics/);
  assert.match(component, /Last MapLibre error/);
  assert.match(component, /new maplibregl\.AttributionControl\(\{ compact: false \}\)/);
  assert.equal(packageJson.dependencies['maplibre-gl'], '^6.21.0');
  assert.equal(packageJson.dependencies.pmtiles, '^4.5.0');
  assert.ok(packageJson.dependencies['mapbox-gl'], 'Mapbox remains while live screens are migrated in later stages');
  assert.ok(packageJson.scripts.build.includes('test/matmove-pmtiles-map.test.mjs'));
  assert.ok(packageJson.scripts['test:release'].includes('test/matmove-pmtiles-map.test.mjs'));
});

test('MatMove light-only style uses valid Shortbread 1.0 layer names and retains OSM credit', async () => {
  const style = await read('../src/lib/matmoveMapStyle.ts');

  for (const layer of [
    'ocean',
    'land',
    'sites',
    'water_polygons',
    'water_lines',
    'water_lines_labels',
    'public_transport',
    'boundaries',
    'streets',
    'buildings',
    'boundary_labels',
    'water_polygons_labels',
    'street_labels',
    'place_labels',
    'pois',
  ]) {
    assert.ok(style.includes(`'source-layer': '${layer}'`), `Missing Shortbread source layer: ${layer}`);
  }

  assert.match(style, /MatMove Light City Map/);
  assert.doesNotMatch(style, /dark|theme/i);
  assert.match(style, /OpenStreetMap contributors/);
  assert.match(style, /https:\/\/www\.openstreetmap\.org\/copyright/);
  assert.match(style, /target="_blank"/);
  assert.match(style, /'text-font': \['Arial', 'Roboto', 'Noto Sans', 'sans-serif'\]/);
});

test('MatMove attribution remains legible and clickable instead of being hidden', async () => {
  const css = await read('../src/components/MatMoveMap.css');
  const component = await read('../src/components/MatMoveMap.tsx');

  assert.match(css, /font-size:\s*9px/);
  assert.match(css, /text-decoration:\s*underline/);
  assert.match(component, /AttributionControl\(\{ compact: false \}\)/);
  assert.doesNotMatch(css, /display:\s*none/);
  assert.doesNotMatch(css, /opacity:\s*0/);
});

test('the visual map preview is explicitly gated by a branch-scoped Vercel flag', async () => {
  const app = await read('../src/App.tsx');
  const preview = await read('../src/pages/MapLibrePreviewPage.tsx');
  const customerMap = await read('../src/components/SierraLeoneMap.tsx');
  const mapLibreLanding = await read('../src/components/SierraLeoneMapLibre.tsx');

  assert.match(app, /VITE_MATMOVE_MAP_PREVIEW\s*===\s*["']1["']/);
  assert.match(app, /\/_internal\/maplibre-preview/);
  assert.match(preview, /MatMoveMap/);
  assert.doesNotMatch(preview, /dark|setTheme|MatMoveMapTheme|theme=/i);
  assert.doesNotMatch(mapLibreLanding, /dark|theme=\"dark\"/i);
  assert.match(preview, /Freetown/);
  assert.match(preview, /Bo/);
  assert.match(preview, /Makeni/);
  assert.match(preview, /Data licence/);
  assert.match(customerMap, /VITE_MATMOVE_SIERRA_MAPLIBRE === '1'/);
  assert.match(customerMap, /LazySierraLeoneMapLibre/);
  assert.match(mapLibreLanding, /mm-sl-district-fill/);
  assert.match(mapLibreLanding, /mm-sl-district-labels/);
  assert.match(mapLibreLanding, /mm-sl-place-labels/);
  assert.match(mapLibreLanding, /mm-sl-road-route-line/);
  assert.match(mapLibreLanding, /if \(import\.meta\.env\.VITE_MATMOVE_SIERRA_MAP_ROUTES_DISABLED === '1'\)/);
  assert.match(mapLibreLanding, /Road-route animation is disabled in this Preview configuration/);
  const previewRouteGuard = mapLibreLanding.indexOf("VITE_MATMOVE_SIERRA_MAP_ROUTES_DISABLED === '1'");
  const providerRequest = mapLibreLanding.indexOf('void requestMatMoveRoute(');
  assert.ok(previewRouteGuard >= 0 && previewRouteGuard < providerRequest, 'No-budget Preview must exit before making a route-provider request');
  assert.match(mapLibreLanding, /requestMatMoveRoute/);
  assert.match(mapLibreLanding, /matMoveRoutingProviderName \+ ' \/ OpenStreetMap road route'/);
  assert.match(mapLibreLanding, /Road routing via/);
  assert.match(mapLibreLanding, /matMoveRoutingProviderUrl/);
  assert.doesNotMatch(mapLibreLanding, /loadGoogleMaps|google\.maps|VITE_GOOGLE_MAPS_API_KEY|Google Maps Directions/);
  assert.doesNotMatch(mapLibreLanding, /VITE_MAPBOX_TOKEN|api\.mapbox\.com\/directions/);
  assert.match(mapLibreLanding, /names\.length !== 16/);
  assert.match(mapLibreLanding, /current === 'error' \? 'error' : 'loading'/);
  assert.match(mapLibreLanding, /zoom=\{fallbackZoom\}/);
  assert.match(mapLibreLanding, /mm-sl-district-labels/);
});

test('read-only MapLibre showcase opens without a Preview Supabase connection', async () => {
  const main = await read('../src/main.tsx');
  const supabase = await read('../src/lib/supabase.ts');
  const previewPage = await read('../src/pages/MapLibrePreviewPage.tsx');

  assert.match(main, /VITE_MATMOVE_MAP_PREVIEW === '1'/);
  assert.match(main, /window\.location\.pathname === '\/_internal\/maplibre-preview'/);
  assert.match(main, /standaloneMapPreview \?/);
  assert.match(main, /MapLibrePreviewPage/);
  assert.match(main, /SecurePreviewDisconnected/);
  assert.match(supabase, /isSupabaseConfigured = Boolean\(supabaseUrl && supabaseAnonKey\)/);
  assert.doesNotMatch(previewPage, /supabase|AuthProvider|wallet|payment/i);
  assert.match(previewPage, /SierraLeoneMapLibre/);
  assert.match(previewPage, /National district overview/);
  assert.match(previewPage, /Automatic route animation is paused in this no-budget Preview/);
});

test('MatMove customer appearance and maps are permanently light-only', async () => {
  const appearance = await read('../src/context/CustomerAppearance.tsx');
  const landing = await read('../src/pages/LandingPage.tsx');
  const map = await read('../src/components/MatMoveMap.tsx');
  const mapCss = await read('../src/components/MatMoveMap.css');
  const styles = await read('../src/index.css');

  assert.ok(appearance.includes("CustomerAppearanceMode = 'light'"));
  assert.ok(appearance.includes("root.dataset.matmoveTheme = 'light'"));
  assert.doesNotMatch(appearance, /'dark'|'system'/);
  assert.doesNotMatch(landing, /useCustomerAppearance|nextAppearanceMode|setMode|dark/i);
  assert.doesNotMatch(map, /MatMoveMapTheme|theme\\?:|currentTheme|appliedTheme/);
  assert.ok(map.includes('data-map-theme="light"'));
  assert.doesNotMatch(mapCss, /data-map-theme=['"]dark['"]/);
  assert.doesNotMatch(styles, /data-matmove-theme="dark"|mm-sierra-map-dark|fallback-dark/);
});
