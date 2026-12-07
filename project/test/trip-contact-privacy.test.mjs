import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261207201048_matmove_trip_contact_privacy_v1.sql', import.meta.url), 'utf8');
const helper = readFileSync(new URL('../src/lib/tripContacts.ts', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8');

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

test('driver dispatch fetches only operational fields and filters customer-specific exclusions server-side', () => {
  const start = dashboard.indexOf("supabase.from('bookings')");
  const end = dashboard.indexOf(".order('created_at'", start);
  assert.ok(start >= 0 && end > start);
  const query = dashboard.slice(start, end);
  const projectionStart = query.indexOf(".select('") + ".select('".length;
  const projectionEnd = query.indexOf("')", projectionStart);
  const projection = query.slice(projectionStart, projectionEnd);
  assert.ok(projection.includes('matmove_fare_version'));
  assert.ok(!projection.includes('rider_id'));
  assert.ok(!projection.includes('matmove_excluded_driver_ids'));
  assert.ok(!projection.includes('passenger_name'));
  assert.ok(!projection.includes('email'));
  assert.ok(query.includes(".neq('rider_id', profile.id)"));
  assert.ok(query.includes('matmove_excluded_driver_ids.is.null'));
  assert.ok(query.includes('matmove_excluded_driver_ids.not.cs.'));
});
