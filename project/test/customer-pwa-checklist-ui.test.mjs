import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('merchant product creation makes multi-photo upload clear and supports swipe gallery navigation', async () => {
  const source = await readFile('src/components/ProductCatalog.tsx', 'utf8');
  assert.match(source, /Tap to upload product images/);
  assert.match(source, /Add at least 2 clear photos/);
  assert.match(source, /draft\.version===null&&draft\.paths\.length<2/);
  assert.match(source, /type="file" multiple/);
  assert.match(source, /onTouchStart/);
  assert.match(source, /onTouchEnd/);
  assert.match(source, /Swipe to view photos/);
});

test('trip receipt uses natural scrolling with one clear download instruction', async () => {
  const source = await readFile('src/components/TripHistory.tsx', 'utf8');
  assert.match(source, /Scroll down to download your receipt\./);
  assert.doesNotMatch(source, /ChevronDown|scrollToReceiptDetails|Full details/);
  assert.match(source, /Download \/ Share full receipt PDF/);
});

test('transfer recipient lookup is authenticated, currency-matched and role-verified', async () => {
  const [helper, route, transferApi, picker, rider, driver, merchant] = await Promise.all([
    readFile('server/transfer-recipient.js', 'utf8'),
    readFile('api/get-live-wallet.js', 'utf8'),
    readFile('api/create-monime-transfer.js', 'utf8'),
    readFile('src/components/TransferRecipientPicker.tsx', 'utf8'),
    readFile('src/pages/RiderDashboard.tsx', 'utf8'),
    readFile('src/pages/DriverDashboard.tsx', 'utf8'),
    readFile('src/pages/MerchantDashboard.tsx', 'utf8')
  ]);
  assert.match(route, /protectedWallet\('read'/);
  assert.match(route, /transfer_recipient_lookup/);
  assert.match(helper, /assertAllowed\(senderProfile, senderWallets, 'transfer'\)/);
  assert.match(helper, /resolveCustomerRole/);
  assert.match(helper, /assertAllowed\(recipientProfile, recipientWallets/);
  assert.match(helper, /verifiedAccount\(db, matching\[0\]\)/);
  assert.match(helper, /Transfers must stay SLE-to-SLE or USD-to-USD/);
  assert.match(transferApi, /resolveCustomerRole/);
  assert.match(transferApi, /recipientRole/);
  assert.match(transferApi, /assertAllowed\(\{ \.\.\.profileResult\.data, role: recipientRole \}/);
  assert.match(picker, /contactPicker\.select\(\['name', 'tel'\]/);
  assert.match(picker, /MatMove only reads the selected name and phone number/);
  assert.match(picker, /ShieldCheck/);
  assert.match(rider, /TransferRecipientPicker/);
  assert.match(merchant, /TransferRecipientPicker/);
  assert.match(driver, /TransferRecipientPicker/);
  assert.match(rider, /Confirm this transfer/);
  assert.match(merchant, /Confirm this transfer/);
  assert.match(driver, /Confirm this transfer/);
});

test('signup and onboarding use international phone entry with Sierra Leone as the default code', async () => {
  const [phoneInput, auth, onboarding, shared] = await Promise.all([
    readFile('src/components/InternationalPhoneInput.tsx', 'utf8'),
    readFile('src/pages/AuthPages.tsx', 'utf8'),
    readFile('src/pages/OnboardingPages.tsx', 'utf8'),
    readFile('shared/customer-access.js', 'utf8')
  ]);
  assert.match(phoneInput, /Sierra Leone \(\+232\)/);
  assert.match(phoneInput, /Other \(enter full number\)/);
  assert.match(phoneInput, /onChange\(digits \? \(code === OTHER \? '\+' \+ digits : code \+ digits\) : ''\)/);
  assert.match(auth, /InternationalPhoneInput/);
  assert.match(onboarding, /InternationalPhoneInput/);
  assert.match(shared, /normalizeCustomerPhone/);
  assert.match(shared, /7,14/);
});

test('offline startup is static and clearly read-only instead of showing a sync animation', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  assert.match(app, /MatMove is offline/);
  assert.match(app, /READ-ONLY SAVED VIEW/);
  assert.match(app, /Live wallet balances, payment statuses and trip bookings cannot be refreshed or confirmed/);
  assert.match(app, /Your saved app shell is available/);
});
