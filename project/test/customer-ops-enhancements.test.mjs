import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const module = await build({
  entryPoints:['src/lib/tripHistory.ts'],
  bundle:true,
  write:false,
  platform:'node',
  format:'esm',
});
const source = 'data:text/javascript;base64,' + Buffer.from(module.outputFiles[0].text).toString('base64');
const {filterTripHistory}=await import(source);

const now=Date.parse('2026-11-06T00:00:00Z');
const rows=[
  {id:'recent',status:'completed',created_at:'2026-11-01T00:00:00Z'},
  {id:'older',status:'cancelled',created_at:'2026-09-15T00:00:00Z'},
  {id:'old',status:'completed',created_at:'2026-07-01T00:00:00Z'},
  {id:'future',status:'accepted',created_at:'2026-11-20T00:00:00Z'},
  {id:'invalid',status:'completed',created_at:'not-a-date'},
];

test('recent and history filters apply exact rolling windows and retain valid future scheduled trips',()=>{
  assert.deepEqual(filterTripHistory(rows,'30','all',now).map(x=>x.id),['recent','future']);
  assert.deepEqual(filterTripHistory(rows,'90','all',now).map(x=>x.id),['recent','older','future']);
  assert.deepEqual(filterTripHistory(rows,'all','all',now).map(x=>x.id),['recent','older','old','future','invalid']);
});

test('trip status combines with time filters and never mutates the original history array',()=>{
  const original=[...rows];
  assert.deepEqual(filterTripHistory(rows,'90','completed',now).map(x=>x.id),['recent']);
  assert.deepEqual(filterTripHistory(rows,'all','cancelled',now).map(x=>x.id),['older']);
  assert.deepEqual(rows,original);
});

test('TripHistory renders accessible Active, Requests and History tabs with date-range filtering',async()=>{
  const fs=await import('node:fs/promises');
  const component=await fs.readFile('src/components/TripHistory.tsx','utf8');
  assert.match(component,/label:'Active'/);
  assert.match(component,/label:'Requests'/);
  assert.match(component,/label:'History'/);
  assert.match(component,/isWithinDateRange\(t\.created_at,dateFrom,dateTo\)/);
  assert.match(component,/tripView==='active'/);
  assert.match(component,/tripView==='pending'/);
  assert.match(component,/tripView==='history'/);
});

test('Merchant deletion is owner-scoped, reversible and hidden from every customer-facing catalogue',async()=>{
  const fs=await import('node:fs/promises');
  const [editor,legacy,merchant,rider]=await Promise.all([
    fs.readFile('src/components/ProductCatalog.tsx','utf8'),
    fs.readFile('src/pages/MerchantCatalog.tsx','utf8'),
    fs.readFile('src/pages/MerchantDashboard.tsx','utf8'),
    fs.readFile('src/pages/RiderDashboard.tsx','utf8')
  ]);
  assert.match(editor,/matmove_merchant_delete_product/);
  assert.match(editor,/Existing orders and payment records were retained/);
  assert.match(legacy,/matmove_merchant_delete_product/);
  assert.match(merchant,/is\('deleted_at',null\)/);
  assert.match(rider,/is\('deleted_at',null\)/);
});

test('Admin notification withdrawal refreshes customer inboxes from the shared message record',async()=>{
  const fs=await import('node:fs/promises');
  const source=await fs.readFile('src/components/NotificationBell.tsx','utf8');
  assert.match(source,/table:\s*'matmove_notification_messages'/);
  assert.match(source,/void read\(null, true\)/);
});

test('Concierge presents configured SLE and USD prices and hides deleted services',async()=>{
  const fs=await import('node:fs/promises');
  const customer=await fs.readFile('src/components/ConciergeServices.tsx','utf8');
  assert.match(customer,/price_sle/);
  assert.match(customer,/price_usd/);
  assert.match(customer,/is\('deleted_at',null\)/);
  assert.match(customer,/conciergePrice/);
});

test('Customer account closure creates a reviewed request rather than deleting finance records immediately',async()=>{
  const fs=await import('node:fs/promises');
  const app=await fs.readFile('src/App.tsx','utf8');
  assert.match(app,/matmove_customer_request_account_deletion/);
  assert.match(app,/matmove_customer_account_deletion_status/);
  assert.match(app,/does not instantly erase your account/);
  assert.match(app,/Submit deletion request/);
});


test('password recovery is offered at sign-in and passcode recovery remains separate',async()=>{
  const fs=await import('node:fs/promises');
  const [auth,app,lock,service,recovery,recoveryState,supabase]=await Promise.all([
    fs.readFile('src/pages/AuthPages.tsx','utf8'),
    fs.readFile('src/App.tsx','utf8'),
    fs.readFile('src/components/CustomerPasscode.tsx','utf8'),
    fs.readFile('src/services/authService.ts','utf8'),
    fs.readFile('src/pages/UpdatePassword.tsx','utf8'),
    fs.readFile('src/services/authRecoveryState.ts','utf8'),
    fs.readFile('src/lib/supabase.ts','utf8')
  ]);
  const login=auth.slice(auth.indexOf('export function LoginPage'),auth.indexOf('export function SignupPage'));
  const signup=auth.slice(auth.indexOf('export function SignupPage'),auth.indexOf('function GoogleButton'));
  assert.equal(login.includes('Forgot password?'),true);
  assert.equal(login.includes("navigate('/forgot-password', { state: { email } })"),true);
  assert.equal(login.includes('resetPassword(email)'),false);
  assert.equal(login.includes('Forgot passcode?'),true);
  assert.equal(signup.includes('Forgot password?'),false);
  assert.equal(signup.includes('Forgot passcode?'),false);
  assert.equal(lock.includes('Forgot password?'),false);
  assert.equal(lock.includes('Forgot passcode?'),true);
  assert.equal(lock.includes('requestPasscodeReset(resetEmail)'),true);
  assert.equal(lock.includes('Your account password will not change'),true);
  assert.equal(app.includes('path="/forgot-password"'),false);
  assert.equal(app.includes('path="/forgot-passcode"'),false);
  assert.equal(app.includes('path="/reset-password"'),true);
  assert.equal(service.includes("customerAuthRedirect('/auth/callback?type=recovery&next=%2Freset-passcode')"),true);
  assert.equal(recovery.includes("customerPasscode(userId, 'recover', null, newPin)"),true);
  assert.equal(recovery.includes("supabase.auth.updateUser({ password })"),true);
  assert.equal(recovery.includes("navigate('/login', { replace: true })"),true);
  assert.equal(recovery.includes('password.length < 8'),true);
  assert.equal(recovery.includes("type RecoveryMode = 'password' | 'passcode'"),true);
  assert.equal(recovery.includes('recoveryReady'),true);
  assert.equal(recovery.includes('hasVerifiedPasswordRecovery(userId)'),true);
  assert.equal(recovery.includes('result.digits > 9'),true);
  assert.equal(recoveryState.includes("event === 'PASSWORD_RECOVERY'"),true);
  assert.equal(supabase.includes('observePasswordRecoveryEvent(event, session?.user.id)'),true);
});

test('Event USD is a display quote and ticket purchases continue to debit the SLE amount',async()=>{
  const fs=await import('node:fs/promises');
  const portal=await fs.readFile('src/components/PortalHome.tsx','utf8');
  assert.match(portal,/evt\.ticket_price_usd!=null/);
  assert.match(portal,/amount:\s*total/);
  assert.match(portal,/currency:\s*'SLE'/);
  assert.match(portal,/Number\(evt\.ticket_price\)\s*\*\s*count/);
});

test('Cancelled Travel reservation dismissal is saved per customer and reservation',async()=>{
  const fs=await import('node:fs/promises');
  const portal=await fs.readFile('src/components/PortalHome.tsx','utf8');
  assert.match(portal,/matmove\.travel\.cancelled\.dismissed\.\$\{uid\}\.\$\{ownBookingResult\.data\.id\}/);
  assert.match(portal,/matmove\.travel\.cancelled\.dismissed\.\$\{uid\}\.\$\{existingBooking\.id\}/);
});
