import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const migration = readFileSync(new URL('../supabase/migrations/20261207183000_matmove_trip_contact_privacy_v1.sql', import.meta.url), 'utf8');
const helper = readFileSync(new URL('../src/lib/tripContacts.ts', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../src/pages/DriverDashboard.tsx', import.meta.url), 'utf8');

test('pre-acceptance dispatch cards never disclose rider or driver contact details', () => {
  assert.match(migration, /create or replace function public\\.matmove_trip_contact_cards_safe/i);
  assert.match(migration, /when v_role in \\('rider', 'merchant'\\) or b\\.driver_id = v_uid/i);
  assert.match(migration, /else null\\s*end/i);
  assert.match(migration, /b\\.driver_id is null[\\s\\S]*?matmove_driver_radar_visible/i);
  assert.doesNotMatch(migration, /adminSettlement|customerRefundMinor|driverAwardMinor|platformShareMinor|investigation/i);
  assert.match(migration, /revoke all on function public\\.matmove_trip_contact_cards_safe\\(uuid\\[\\]\\) from public, anon/i);
  assert.match(migration, /grant execute on function public\\.matmove_trip_contact_cards_safe\\(uuid\\[\\]\\) to authenticated/i);
  assert.match(migration, /revoke all on function public\\.matmove_trip_contact_cards\\(uuid\\[\\]\\) from public, anon, authenticated/i);
});

test('customer and driver clients use only the privacy-scoped contact RPC', () => {
  assert.match(helper, /matmove_trip_contact_cards_safe/);
  assert.doesNotMatch(helper, /matmove_trip_contact_cards'/);
  assert.match(dashboard, /r\\.driver_id===profile\\.id \\? \\(r\\.rider\\?\\.full_name/);
  assert.match(dashboard, /Contact protected/);
});
