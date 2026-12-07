import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const appearance = await read('../src/context/CustomerAppearance.tsx');
const main = await read('../src/main.tsx');
const app = await read('../src/App.tsx');
const css = await read('../src/index.css');
const camera = await read('../src/components/DocumentUpload.tsx');

test('customer appearance supports light, dark and system modes with local persistence', () => {
  assert.match(appearance, /CustomerAppearanceMode = 'light' \| 'dark' \| 'system'/);
  assert.match(appearance, /matmove:appearance:v1/);
  assert.match(appearance, /prefers-color-scheme: dark/);
  assert.match(appearance, /data\.matmoveTheme = resolvedMode/);
  assert.match(appearance, /localStorage\.setItem/);
  assert.match(main, /CustomerAppearanceProvider/);
  assert.match(app, /useCustomerAppearance/);
  assert.match(app, /title:'Light'/);
  assert.match(app, /title:'Dark'/);
  assert.match(app, /title:'System'/);
  assert.match(app, /activePanel === 'appearance'/);
  assert.match(app, /Appearance/);
});

test('dark theme uses the MatMove palette across customer shell and public landing', () => {
  assert.match(css, /:root\[data-matmove-theme="dark"\]/);
  assert.match(css, /\.portal-shell \.mm-portal-nav-inner/);
  assert.match(css, /\.mm-geospatial-landing/);
  assert.match(css, /--mm-theme-surface/);
  assert.match(css, /prefers-reduced-motion:no-preference/);
});

test('KYC documents and selfies have explicit camera capture and file fallbacks', () => {
  assert.match(camera, /cameraInput/);
  assert.match(camera, /fileInput/);
  assert.match(camera, /capture=\{type==='selfie'\?'user':'environment'\}/);
  assert.match(camera, /Take selfie/);
  assert.match(camera, /Take photo/);
  assert.match(camera, /Choose file \/ PDF/);
  assert.match(camera, /verifyKycDocument\(next,userId\)/);
  assert.match(camera, /Your previous document was kept/);
});
