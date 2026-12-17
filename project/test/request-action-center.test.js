import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('Rider and Merchant Trips expose unfinished requests and a real cancellation action', async () => {
  const source = await read('../src/components/TripHistory.tsx');
  const switcher = await read('../src/components/CustomerTripSwitcher.tsx');
  assert.match(switcher, /onSelect\(b\.id\);onRefresh\?\.\(\)/);
  assert.match(source, /aria-label="Trips"/);
  assert.match(source, /\.in\('status',tripStatuses\[tripView\]\)/);
  assert.match(source, /\.select\('\*',\{count:'exact'\}\)/);
  assert.match(source, /\.limit\(5\)\.abortSignal\(controller\.signal\)/);
  assert.match(source, /select\('id',\{count:'exact',head:true\}\)/);
  assert.match(source, /const counts=\{active:countResults\[0\]\.count!,pending:countResults\[1\]\.count!,history:countResults\[2\]\.count!\}/);
  assert.match(source, /setTripCounts\(counts\)/);
  assert.match(source, /tripHistoryCache\.set\(tripHistoryCacheKey\(id,role,tripView\)/);
  assert.match(source, /currentTripCounts\[tripView\]>0/);
  assert.match(source, /query\.gte\('created_at'/);
  assert.match(source, /query\.lt\('created_at'/);
  assert.match(source, /\.range\(offset,offset\+49\)/);
  assert.match(source, /\.eq\(role==='driver'\?'driver_id':'rider_id',id\)/);
  assert.match(source, /updateRide\('cancel',t\.id\)/);
  assert.match(source, /View request/);
  assert.match(source, /'Cancel'/);
  assert.match(source, /refund is still being verified/i);
});

test('Admin cash refund legs are included in the scheduled queue and reconciled by their existing idempotent transfer ID', async () => {
  const api = await read('../server/ride-api.js');
  const cash = await read('../server/cash-ride-payments.js');
  assert.match(api, /and\(leg_kind\.eq\.refund,status\.eq\.ready\)/);
  assert.match(cash, /leg\.leg_kind === 'refund' && leg\.status === 'ready'/);
  assert.match(cash, /payment\?\.status === 'refund_pending'/);
  assert.match(cash, /runCashLeg\(db, bookingId, leg\.leg_kind, provider\)/);
});

test('Admin cancellation is dispatch-authorized, idempotent and keeps paid bookings open until refund verification', async () => {
  const migration = await read('../supabase/migrations/20261114150854_matmove_admin_cancel_refund_stale_request_sweep_v1.sql');
  assert.match(migration, /public\.matmove_dispatch_actor\(\)/);
  assert.match(migration, /public\.matmove_admin_cancel_booking/);
  assert.match(migration, /p_request_id/);
  assert.match(migration, /set state='refunding'/);
  assert.match(migration, /set status='refund_pending'/);
  assert.match(migration, /matmove_cash_ride_legs/);
  assert.match(migration, /matmove_dispatch_audit/);
  assert.match(migration, /matmove_cash_ride_payments where booking_id=b\.id/);
});

test('Supabase stale-request Cron remains protected and Vercel schedules the unified payment reconciler daily', async () => {
  const api = await read('../server/ride-api.js');
  const migration = await read('../supabase/migrations/20261114150854_matmove_admin_cancel_refund_stale_request_sweep_v1.sql');
  const cronMigration = await read('../supabase/migrations/20261114151012_matmove_stale_request_sweep_cron_v2.sql');
  const routes = await read('../vercel.json');
  assert.match(api, /db\.rpc\('matmove_ride_stale_request_sweep'\)/);
  assert.match(api, /staleRequests: staleSweep\.data/);
  assert.match(migration, /matmove-ride-reconciliation-v1/);
  assert.match(cronMigration, /matmove-stale-request-sweep-v1/);
  assert.match(cronMigration, /\*\/5 \* \* \* \*/);
  assert.match(routes, /"path": "\/api\/reconcile-all-payments"/);
  assert.match(routes, /"schedule": "0 0 \* \* \*"/);
});

test('automatic abandonment never cancels a request with any payment ledger or an assigned driver', async () => {
  const migration = await read('../supabase/migrations/20261114150854_matmove_admin_cancel_refund_stale_request_sweep_v1.sql');
  assert.match(migration, /interval '30 minutes'/);
  assert.match(migration, /interval '60 minutes'/);
  assert.match(migration, /b\.driver_id is null/);
  assert.match(migration, /not exists\(select 1 from public\.ride_payments/);
  assert.match(migration, /not exists\(select 1 from public\.matmove_cash_ride_payments/);
  assert.match(migration, /matmove_ride_investigation_tickets/);
});

test('Admin can cancel an in-progress digital ride through full refund, but cannot auto-cancel an uncertain cash handover', async () => {
  const migration = await read('../supabase/migrations/20261114151824_matmove_admin_cancel_in_progress_digital_v2.sql');
  assert.match(migration, /'in_progress'/);
  assert.match(migration, /b\.status='in_progress' and b\.payment_method='cash'/);
  assert.match(migration, /PAYMENT_LEDGER_MISSING/);
  assert.match(migration, /paymentMethod/);
});

test('Admin can trigger immediate server-side refund reconciliation using a dispatch-authorized session', async () => {
  const api = await read('../server/ride-api.js');
  assert.match(api, /async function adminReconcileBooking/);
  assert.match(api, /matmove_dispatch_actor/);
  assert.match(api, /reconcileCashRide\(db,bookingId\)/);
  assert.match(api, /reconcileRide\(db,bookingId\)/);
  assert.match(api, /Access-Control-Allow-Origin/);
  assert.match(api, /'admin_reconcile'/);
  assert.match(api, /refundVerified:paymentStatus==='refunded'/);
});

test('Admin cannot auto-cancel a cash ride once a driver is linked to the cash ledger', async () => {
  const migration = await read('../supabase/migrations/20261114153128_matmove_cash_admin_cancel_handover_guard_v1.sql');
  assert.match(migration, /cp\.driver_id is not null/);
  assert.match(migration, /CASH_HANDOVER_REVIEW_REQUIRED/);
});
