import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('ride planning motion stays within 150–300 ms and dragging remains immediate', async () => {
  const [rider, picker, css] = await Promise.all([
    read('../src/pages/RiderDashboard.tsx'),
    read('../src/components/RideLocationPicker.tsx'),
    read('../src/index.css'),
  ]);
  assert.match(rider, /transition:bookingSheetDragging\?'none':'height 260ms cubic-bezier\(\.22,1,\.36,1\)'/);
  assert.match(picker, /transition:locationSheetDragging\?'none':'height 260ms cubic-bezier\(\.22,1,\.36,1\)'/);
  assert.doesNotMatch(rider, /height 380ms/);
  assert.doesNotMatch(picker, /height 380ms/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.mm-ride-booking-sheet,[\s\S]*?transition:\s*none\s*!important;/);
});

test('verified cash success presentation only appears after explicit settled, successful, non-pending results', async () => {
  const [rider, driver, merchant, successUi, css] = await Promise.all([
    read('../src/pages/RiderDashboard.tsx'),
    read('../src/pages/DriverDashboard.tsx'),
    read('../src/pages/MerchantDashboard.tsx'),
    read('../src/components/CashMonimeSuccess.tsx'),
    read('../src/index.css'),
  ]);

  assert.match(rider, /payment\?\.status === 'settled' && result\.success === true && result\.pending === false[\s\S]{0,350}setCashSuccessOpen\(true\)/);
  assert.match(driver, /payment\?\.status === 'settled' && result\.success === true && result\.pending === false[\s\S]{0,400}setCashSuccessOpen\(true\)/);
  assert.match(driver, /status\.success === true && status\.pending === false && status\.payment\?\.status === 'settled'[\s\S]{0,250}setCashSuccessOpen\(true\)/);
  assert.match(merchant, /payment\?\.status === 'settled' && result\.success === true && result\.pending === false[\s\S]{0,350}Cash handover confirmed by both parties/);

  assert.match(successUi, /Verified with Monime/);
  assert.match(successUi, /Transaction successful/);
  assert.match(successUi, /mm-cash-success-backdrop/);
  assert.match(successUi, /mm-cash-success-card/);
  assert.match(css, /mm-cash-success-fade 180ms/);
  assert.match(css, /mm-cash-success-rise 220ms/);
});

test('rider payment does not claim driver credit while the payout is still pending', async () => {
  const rider = await read('../src/pages/RiderDashboard.tsx');
  const handlerStart = rider.indexOf('const executeRidePayment =');
  const pendingStart = rider.indexOf('if (result.pending === true)', handlerStart);
  const settledCheck = rider.indexOf('if (result.success !== true || result.pending !== false || result.payment?.settled !== true)', pendingStart);
  assert.ok(handlerStart >= 0 && pendingStart > handlerStart && settledCheck > pendingStart);
  const pendingBranch = rider.slice(pendingStart, settledCheck);
  assert.match(pendingBranch, /Payment is still being verified/);
  assert.match(pendingBranch, /setActiveBooking/);
  assert.doesNotMatch(pendingBranch, /Driver credited/);
  assert.match(rider, /Driver credited SLE[\s\S]{0,160}setActiveBooking\(null\)/);
});

test('reduced-motion disables both ride-sheet transitions and verified-success entrance animation', async () => {
  const css = await read('../src/index.css');
  const reducedMotion = css.slice(css.lastIndexOf(marker()));
  assert.match(reducedMotion, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(reducedMotion, /\.mm-ride-booking-sheet/);
  assert.match(reducedMotion, /\.portal-shell \.mm-ride-location-sheet/);
  assert.match(reducedMotion, /\.mm-cash-success-backdrop/);
  assert.match(reducedMotion, /\.mm-cash-success-card/);
  assert.match(reducedMotion, /transition:\s*none\s*!important/);
  assert.match(reducedMotion, /animation:\s*none\s*!important/);
});

function marker() {
  return '/* Set 6 — restrained transitions; financial success remains server-verified. */';
}
