import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('Admin notification and sensitive governance RPCs reject expired sessions', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create function public.matmove_admin_session_valid()
      returns boolean language sql stable security definer as $$
        select coalesce(current_setting('test.admin_session_valid', true), 'false') = 'true'
      $$;
      create function public.matmove_admin_can(p_section text)
      returns boolean language sql stable security definer as $$
        select public.matmove_admin_session_valid()
      $$;
      create table public.matmove_staff_access (
        id uuid primary key,
        is_active boolean not null,
        is_owner boolean not null,
        removed_at timestamptz,
        permissions jsonb not null default '[]'::jsonb
      );
      insert into public.matmove_staff_access(id,is_active,is_owner,permissions)
      values('40000000-0000-4000-8000-000000000001',true,true,'[]'::jsonb);

      create function public.matmove_admin_audit_feed(p_limit integer default 250)
      returns jsonb language sql security definer as $$ select jsonb_build_object('base',true) $$;
      create function public.matmove_admin_bulk_update_role(p_user_ids uuid[],p_new_role text)
      returns boolean language sql security definer as $$ select true $$;
      create function public.matmove_admin_restore_customer_role(p_user_id uuid)
      returns jsonb language sql security definer as $$ select jsonb_build_object('restored',p_user_id) $$;
      create function public.matmove_admin_set_staff_role(p_user_id uuid)
      returns boolean language sql security definer as $$ select true $$;
    `);

    await db.exec(await readFile(new URL('../supabase/migrations/20261207201058_matmove_notification_admin_session_guard_v1.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(new URL('../supabase/migrations/20261207201107_matmove_admin_sensitive_rpc_session_guard_v1.sql', import.meta.url), 'utf8'));
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", ['40000000-0000-4000-8000-000000000001']);
    for (const signature of [
      'public.matmove_admin_audit_feed(integer)',
      'public.matmove_admin_bulk_update_role(uuid[],text)',
      'public.matmove_admin_restore_customer_role(uuid)',
      'public.matmove_admin_set_staff_role(uuid)'
    ]) {
      const anon = await db.query(
        'select has_function_privilege($1,$2,\'EXECUTE\') as allowed',
        ['anon', signature]
      );
      assert.equal(anon.rows[0].allowed, false);
      const authenticated = await db.query(
        'select has_function_privilege($1,$2,\'EXECUTE\') as allowed',
        ['authenticated', signature]
      );
      assert.equal(authenticated.rows[0].allowed, true);
    }
    const notificationAnon = await db.query(
      "select has_function_privilege('anon','public.matmove_notification_sender()','EXECUTE') as allowed"
    );
    assert.equal(notificationAnon.rows[0].allowed, false);
    const notificationAuthenticated = await db.query(
      "select has_function_privilege('authenticated','public.matmove_notification_sender()','EXECUTE') as allowed"
    );
    assert.equal(notificationAuthenticated.rows[0].allowed, true);

    await db.query("select set_config('test.admin_session_valid','false',false)");
    const expiredCalls = [
      "select public.matmove_notification_sender()",
      "select public.matmove_admin_audit_feed(25)",
      "select public.matmove_admin_bulk_update_role(array['40000000-0000-4000-8000-000000000001']::uuid[],'rider')",
      "select public.matmove_admin_restore_customer_role('40000000-0000-4000-8000-000000000001')",
      "select public.matmove_admin_set_staff_role('40000000-0000-4000-8000-000000000001')"
    ];
    for (const query of expiredCalls) {
      await assert.rejects(db.query(query), /SESSION_INVALID/);
    }

    await db.query("select set_config('test.admin_session_valid','true',false)");
    assert.equal((await db.query('select public.matmove_notification_sender() as actor')).rows[0].actor, '40000000-0000-4000-8000-000000000001');
    assert.equal((await db.query('select public.matmove_admin_audit_feed(25) as result')).rows[0].result.base, true);
    assert.equal((await db.query("select public.matmove_admin_bulk_update_role(array['40000000-0000-4000-8000-000000000001']::uuid[],'rider') as result")).rows[0].result, true);
    assert.equal((await db.query("select public.matmove_admin_restore_customer_role('40000000-0000-4000-8000-000000000001') as result")).rows[0].result.restored, '40000000-0000-4000-8000-000000000001');
    assert.equal((await db.query("select public.matmove_admin_set_staff_role('40000000-0000-4000-8000-000000000001') as result")).rows[0].result, true);

    const basePrivilege = await db.query(
      "select has_function_privilege('authenticated','public.matmove_admin_bulk_update_role_staff_base(uuid[],text)','EXECUTE') as allowed"
    );
    assert.equal(basePrivilege.rows[0].allowed, false);
  } finally {
    await db.close();
  }
});
