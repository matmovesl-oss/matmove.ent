import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');
const appearance = await read('../src/context/CustomerAppearance.tsx');
const main = await read('../src/main.tsx');
const app = await read('../src/App.tsx');
const css = await read('../src/index.css');
const camera = await read('../src/components/DocumentUpload.tsx');
const profile = await read('../src/components/AccountProfile.tsx');
const onboarding = await read('../src/pages/OnboardingPages.tsx');
const authShell = await read('../src/components/AuthShell.tsx');
const landing = await read('../src/pages/LandingPage.tsx');
const profile = await read('../src/components/AccountProfile.tsx');
const onboarding = await read('../src/pages/OnboardingPages.tsx');
const authShell = await read('../src/components/AuthShell.tsx');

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
  assert.match(landing, /useCustomerAppearance/);
  assert.match(landing, /aria-label=\{`Switch to/);
  assert.match(authShell, /useCustomerAppearance/);
  assert.match(authShell, /Switch to/);
});

test('dark theme uses the MatMove palette across customer shell and public landing', () => {
  assert.match(css, /:root\[data-matmove-theme="dark"\]/);
  assert.match(css, /\.portal-shell \.mm-portal-nav-inner/);
  assert.match(css, /\.mm-geospatial-landing/);
  assert.match(css, /--mm-theme-surface/);
  assert.match(css, /mm-landing-actions button\[aria-label\^="Switch to"\]/);
  assert.match(css, /mm-auth-shell section > button\[aria-label\^="Switch to"\]/);
  assert.match(css, /prefers-reduced-motion:no-preference/);
  assert.match(css, /\\.mm-auth-shell/);
  assert.match(css, /\\.mm-onboarding-shell/);
  assert.match(authShell, /mm-auth-shell/);
  assert.match(authShell, /mm-onboarding-shell/);
  assert.match(css, /\\.mm-auth-shell/);
  assert.match(css, /\\.mm-onboarding-shell/);
  assert.match(authShell, /mm-auth-shell/);
  assert.match(authShell, /mm-onboarding-shell/);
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
  assert.match(profile, /capture="user"/);
  assert.match(profile, /Take profile photo/);
  assert.match(profile, /Choose from device/);
  assert.match(onboarding, /showDisplayName=\\{false\\}/);
  assert.match(onboarding, /onboarding-profile-photo/);
  assert.match(profile, /capture="user"/);
  assert.match(profile, /Take profile photo/);
  assert.match(profile, /Choose from device/);
  assert.match(onboarding, /showDisplayName=\{false\}/);
  assert.match(onboarding, /onboarding-profile-photo/);
});


test('onboarding automatically advances after valid personal details and verified uploads', () => {
  assert.match(onboarding, /detailsChanged/);
  assert.match(onboarding, /autoAdvancingDetails/);
  assert.match(onboarding, /setTimeout\(\(\) => \{/);
  assert.match(onboarding, /navigate\('\/onboarding\/identity'\)/);
  assert.match(onboarding, /documentsChanged/);
  assert.match(onboarding, /autoAdvancingDocuments/);
  assert.match(onboarding, /navigate\('\/onboarding\/selfie'\)/);
  assert.match(onboarding, /selfieChanged/);
  assert.match(onboarding, /autoAdvancingSelfie/);
  assert.match(onboarding, /nextSelfiePath/);
  assert.match(onboarding, /Continue to selfie/);
});

test('KYC success animation appears only in the server-confirmed submitted state and respects reduced motion', () => {
  assert.match(onboarding, /matmove_submit_customer_kyc/);
  assert.match(onboarding, /navigate\('\/onboarding\/submitted'\)/);
  assert.match(onboarding, /mm-kyc-success-check/);
  assert.match(css, /@keyframes mm-kyc-check-pop/);
  assert.match(css, /@keyframes mm-kyc-check-stroke/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
});
