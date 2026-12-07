import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('notification preferences isolate each customer and only filter promotional destinations', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create schema private;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create table public.profiles(
        id uuid primary key references auth.users(id),
        role text not null,
        created_at timestamptz not null default now()
      );
      create table public.matmove_notification_messages(
        id bigserial primary key,
        sender_id uuid not null,
        request_key uuid not null,
        audience text not null,
        target_id uuid,
        title text not null,
        body text not null,
        destination text,
        recipient_count integer not null default 0,
        created_at timestamptz not null default now(),
        deleted_at timestamptz
      );
      create table public.matmove_notification_inbox(
        id bigserial primary key,
        message_id bigint not null references public.matmove_notification_messages(id),
        user_id uuid not null references auth.users(id)
      );
      create function public.matmove_notification_customer(p_id uuid)
      returns boolean language sql stable security definer as $$
        select exists(
          select 1 from public.profiles p join auth.users u on u.id=p.id
          where p.id=p_id and p.role in ('rider','driver','merchant')
        )
      $$;
      create function public.matmove_notification_sender()
      returns uuid language plpgsql stable security definer as $$
      begin
        if auth.uid() is null then raise exception 'AUTH: Sign in to Admin.'; end if;
        return auth.uid();
      end;
      $$;
    `);

    const migration = await readFile(new URL('../supabase/migrations/20261207201038_matmove_notification_preferences_v1.sql', import.meta.url), 'utf8');
    await db.exec(migration);

    const admin = '70000000-0000-4000-8000-000000000001';
    const riderA = '70000000-0000-4000-8000-000000000002';
    const riderB = '70000000-0000-4000-8000-000000000003';
    const driver = '70000000-0000-4000-8000-000000000004';
    await db.query('insert into auth.users(id) values($1),($2),($3),($4)', [admin,riderA,riderB,driver]);
    await db.query(
      "insert into public.profiles(id,role) values($1,'staff'),($2,'rider'),($3,'rider'),($4,'driver')",
      [admin,riderA,riderB,driver]
    );

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [riderA]);
    const defaultPreference = await db.query('select public.matmove_notification_preferences() as result');
    assert.equal(defaultPreference.rows[0].result.promotional_updates, true);
    await db.query('select public.matmove_notification_preferences_update(false)');
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [riderB]);
    await db.query('select public.matmove_notification_preferences_update(true)');

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [riderA]);
    const riderASetting = await db.query('select public.matmove_notification_preferences() as result');
    assert.equal(riderASetting.rows[0].result.promotional_updates, false);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [riderB]);
    const riderBSetting = await db.query('select public.matmove_notification_preferences() as result');
    assert.equal(riderBSetting.rows[0].result.promotional_updates, true);

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [admin]);
    const homeSend = await db.query(
      'select public.matmove_admin_send_notification($1::uuid,$2::text,$3::uuid,$4::text,$5::text,$6::text) as result',
      ['80000000-0000-4000-8000-000000000001','all',null,'Home update','A promotional home update','home']
    );
    assert.equal(homeSend.rows[0].result.recipient_count, 2);
    const homeRecipients = await db.query(
      'select user_id from public.matmove_notification_inbox where message_id=$1 order by user_id',
      [homeSend.rows[0].result.id]
    );
    assert.deepEqual(homeRecipients.rows.map(row => row.user_id), [riderB,driver]);

    const walletSend = await db.query(
      'select public.matmove_admin_send_notification($1,$2,$3,$4,$5,$6) as result',
      ['80000000-0000-4000-8000-000000000002','all',null,'Wallet update','A transactional wallet update','wallet']
    );
    assert.equal(walletSend.rows[0].result.recipient_count, 3);
    const walletRecipients = await db.query(
      'select user_id from public.matmove_notification_inbox where message_id=$1 order by user_id',
      [walletSend.rows[0].result.id]
    );
    assert.deepEqual(walletRecipients.rows.map(row => row.user_id), [riderA,riderB,driver]);

    const directAccess = await db.query(
      "select has_table_privilege('authenticated','private.matmove_notification_preferences','SELECT') as auth_select, has_table_privilege('service_role','private.matmove_notification_preferences','SELECT') as service_select"
    );
    assert.equal(directAccess.rows[0].auth_select, false);
    assert.equal(directAccess.rows[0].service_select, false);
    const schemaAccess = await db.query(
      "select has_schema_privilege('authenticated','private','USAGE') as auth_usage, has_schema_privilege('service_role','private','USAGE') as service_usage"
    );
    assert.equal(schemaAccess.rows[0].auth_usage, false);
    assert.equal(schemaAccess.rows[0].service_usage, false);
  } finally {
    await db.close();
  }
});
