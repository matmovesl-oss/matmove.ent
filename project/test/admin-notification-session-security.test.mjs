import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('notification administration requires a current registered Admin session and permission', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261207195000_matmove_notification_admin_session_guard_v1.sql', import.meta.url), 'utf8');
  assert.ok(sql.includes('create or replace function public.matmove_notification_sender()'));
  assert.ok(sql.includes('public.matmove_admin_session_valid()'));
  assert.ok(sql.includes('SESSION_INVALID: Your Admin session has expired.'));
  assert.ok(sql.includes("a.is_active = true"));
  assert.ok(sql.includes("a.is_owner or a.permissions ? 'notifications'"));
  assert.ok(sql.indexOf('public.matmove_admin_session_valid()') < sql.indexOf('from public.matmove_staff_access'));
});
