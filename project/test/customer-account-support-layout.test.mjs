import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('customer header keeps notifications on Home and exposes a dedicated Account inbox', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const start = app.indexOf('const accountHeader=');
  const end = app.indexOf('</header>', start);
  assert.ok(start >= 0 && end > start, 'customer header should be present');
  const header = app.slice(start, end);
  assert.doesNotMatch(header, /<CustomerSupport/);
  assert.match(header, /Quick guide/);
  assert.match(header, /<NotificationBell/);
  assert.ok(header.includes("activeSection==='home'&&("));
  assert.ok(!header.includes("activeSection==='account'&&("));
  assert.match(header, /<MatMoveHelp/);
});

test('Account exposes its dedicated notification inbox row without a header duplicate', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const start = app.indexOf('function AccountSection(');
  const nextSection = app.indexOf('function PortalNavigation', start);
  assert.ok(start >= 0 && nextSection > start);
  const account = app.slice(start, nextSection);
  assert.equal((account.match(/variant="account"/g) || []).length, 1, 'Account should have one Notifications entry');
  const notificationRow = account.indexOf('variant="account"');
  const accountList = account.lastIndexOf('divide-y divide-slate-100', notificationRow);
  assert.ok(notificationRow > 0 && accountList > 0, 'Notifications should be inside the shared Account list, not a standalone card');
  assert.doesNotMatch(account, /Lock app|CustomerAppSecurity|CustomerPasscode/);
  assert.match(account, /Account & Profile/);
  assert.match(account, /if \(activePanel === 'notifications'\)[\s\S]*?<NotificationBell[\s\S]*?<NotificationPreferences/);
});

test('Account keeps one Support Media entry and removes the legacy Customer Support card', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const account = app.indexOf('function AccountSection(');
  const mediaRow = app.indexOf("setActivePanel('support-media')", account);
  const dangerZone = app.indexOf('<section className="mb-4 rounded-2xl border border-red-100 bg-white p-4">', account);
  assert.ok(account >= 0 && mediaRow > account && dangerZone > mediaRow);
  const accountContent = app.slice(account, dangerZone);
  assert.ok(accountContent.includes('<b>Support Media</b>'));
  assert.equal(accountContent.includes('<CustomerSupport'), false);
  assert.equal(accountContent.includes('WHATSAPP_NUMBER'), false);
  assert.equal(accountContent.includes('wa.me'), false);
  assert.equal(accountContent.includes('Chat with Support'), false);
  assert.equal(accountContent.includes('<h2 className="flex items-center gap-2 font-bold text-slate-900">Customer Support'), false);
  assert.equal(app.includes("const CustomerSupport = lazy"), false);
  assert.ok(app.includes("const SupportMediaPage = lazy"));
});

test('Support Media uses the Admin-managed WhatsApp contact instead of a hardcoded customer link', async () => {
  const media = await readFile('src/components/SupportMediaPage.tsx', 'utf8');
  assert.ok(media.includes("from('matmove_public_contacts')"));
  assert.ok(media.includes(".eq('is_active',true)"));
  assert.ok(media.includes('item.whatsapp_phone'));
  assert.ok(media.includes("https://wa.me/"));
});
test('Account Support & Socials does not duplicate the separate WhatsApp link', async () => {
  const support = await readFile('src/components/CustomerSupport.tsx', 'utf8');
  assert.match(support, /hideWhatsappLink\?:boolean/);
  assert.match(support, /!hideWhatsappLink&&whatsappDigits/);
  assert.match(support, /hideWhatsappLink\?"inline":"hidden sm:inline"/);
});

test('Account exposes a persistent opt-in for promotional notifications without disabling transactional alerts', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const preferences = await readFile('src/components/NotificationPreferences.tsx', 'utf8');
  assert.ok(app.includes("const NotificationPreferences = lazy"));
  assert.ok(app.includes('<NotificationPreferences'));
  assert.ok(preferences.includes("matmove_notification_preferences"));
  assert.ok(preferences.includes("matmove_notification_preferences_update"));
  assert.ok(preferences.includes('role="switch"'));
  assert.ok(preferences.includes('Ride, wallet, payment, account and KYC notifications remain enabled'));
});

test('Account removes the retired Appearance control while preserving Notifications and Profile', async () => {
  const app = await readFile('src/App.tsx', 'utf8');
  const start = app.indexOf('function AccountSection(');
  const end = app.indexOf('function PortalNavigation', start);
  assert.ok(start >= 0 && end > start);
  const account = app.slice(start, end);
  assert.doesNotMatch(account, /Appearance|activePanel === 'appearance'/);
  assert.doesNotMatch(app, /activePanel === 'appearance'/);
  assert.match(account, /variant="account"/);
  assert.match(account, /Profile & personal details/);
  assert.match(account, /setActivePanel\('notifications'\)/);
});
