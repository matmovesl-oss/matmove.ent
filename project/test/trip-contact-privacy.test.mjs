import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261207201048_matmove_trip_contact_privacy_v1.sql', import.meta.url), 'utf8');
const helper = readFileSync(new URL('../src/lib/tripContacts.ts', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8');
const dispatchMigration = readFileSync(new URL('../supabase/migrations/20261207203247_matmove_driver_dispatch_rpc_privacy_v1.sql', import.meta.url), 'utf8');

test('pre-acceptance dispatch cards never disclose rider or driver contact details', () => {
  assert.ok(migration.includes('create or replace function public.matmove_trip_contact_cards_safe'));
  assert.ok(migration.includes("when v_role in ('rider', 'merchant') or b.driver_id = v_uid"));
  assert.ok(migration.includes('b.driver_id is null'));
  assert.ok(migration.includes('matmove_driver_radar_visible'));
  assert.ok(migration.includes("when v_role = 'driver' and b.driver_id is distinct from v_uid then null"));
  assert.ok(!migration.includes('adminSettlement'));
  assert.ok(!migration.includes('customerRefundMinor'));
  assert.ok(!migration.includes('driverAwardMinor'));
  assert.ok(!migration.includes('platformShareMinor'));
  assert.ok(!migration.includes("'investigation',"));
  assert.ok(migration.includes('revoke all on function public.matmove_trip_contact_cards_safe(uuid[]) from public, anon'));
  assert.ok(migration.includes('grant execute on function public.matmove_trip_contact_cards_safe(uuid[]) to authenticated'));
  assert.ok(migration.includes('create or replace function public.matmove_trip_contact_cards(p_booking_ids uuid[])'));
  assert.ok(migration.includes('select public.matmove_trip_contact_cards_safe(p_booking_ids)'));
  assert.ok(migration.includes('revoke all on function public.matmove_trip_contact_cards(uuid[]) from public, anon'));
  assert.ok(migration.includes('grant execute on function public.matmove_trip_contact_cards(uuid[]) to authenticated'));
});

test('customer and driver clients use only the privacy-scoped contact RPC', () => {
  assert.ok(helper.includes('matmove_trip_contact_cards_safe'));
  assert.ok(!helper.includes("matmove_trip_contact_cards'"));
  assert.ok(dashboard.includes("r.driver_id===profile.id ? (r.rider?.full_name || 'Customer') : 'Customer details after acceptance'"));
  assert.ok(dashboard.includes('Contact protected'));
});

test('driver dashboard uses the server-scoped dispatch RPC instead of raw booking reads', () => {
  assert.ok(dashboard.includes("supabase.rpc('matmove_driver_dispatch_requests')"));
  assert.ok(!dashboard.includes("supabase.from('bookings')"));
  assert.ok(dispatchMigration.includes('create or replace function public.matmove_driver_dispatch_requests()'));
  assert.ok(dispatchMigration.includes('public.matmove_preferences_role(v_uid)'));
  assert.ok(dispatchMigration.includes('public.matmove_driver_radar_visible(b.rider_id, b.driver_id, b.status)'));
  assert.ok(dispatchMigration.includes('public.matmove_driver_presence presence'));
  assert.ok(dispatchMigration.includes('presence.is_online is true'));
  assert.ok(dispatchMigration.includes("presence.last_seen_at > now() - interval '45 seconds'"));
  assert.ok(dispatchMigration.includes('b.rider_id is distinct from v_uid'));
  assert.ok(dispatchMigration.includes("b.matmove_excluded_driver_ids, '{}'::uuid[]"));
  assert.ok(dispatchMigration.includes("'payment_method', case when b.driver_id = v_uid then b.payment_method else null end"));
  assert.ok(!dispatchMigration.includes("'passenger_name'"));
  assert.ok(!dispatchMigration.includes("'rider_id', b.rider_id"));
  assert.ok(!dispatchMigration.includes("'matmove_excluded_driver_ids',"));
});
