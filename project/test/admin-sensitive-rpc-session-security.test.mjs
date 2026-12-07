import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('sensitive Admin RPCs enforce the registered session before owner or permission checks', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261207200000_matmove_admin_sensitive_rpc_session_guard_v1.sql', import.meta.url), 'utf8');
  const names = [
    'matmove_admin_audit_feed',
    'matmove_admin_bulk_update_role',
    'matmove_admin_restore_customer_role',
    'matmove_admin_set_staff_role'
  ];
  for (const name of names) {
    assert.ok(sql.includes(`create function public.${name}(`));
    assert.ok(sql.includes(`public.${name}_staff_base`));
  }
  assert.equal((sql.match(/not public\.matmove_admin_session_valid\(\)/g) || []).length, 4);
  assert.ok(sql.includes("public.matmove_admin_can('logs')"));
  assert.ok(sql.includes('revoke all on function public.matmove_admin_bulk_update_role_staff_base(uuid[], text)'));
  assert.ok(sql.includes('revoke all on function public.matmove_admin_restore_customer_role_staff_base(uuid)'));
});
