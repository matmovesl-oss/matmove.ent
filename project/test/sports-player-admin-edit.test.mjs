import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(new URL('../supabase/migrations/20261130173800_matmove_sports_player_details_admin_edit_v1.sql', import.meta.url), 'utf8');

async function setup() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function public.matmove_admin_can(p_section text)
    returns boolean language sql stable as $$
      select p_section = 'sports'
        and coalesce(current_setting('app.sports_admin', true), 'false') = 'true'
    $$;

    create table public.profiles (
      id uuid primary key,
      display_name text not null
    );
    create table public.matmove_sports_players (
      id uuid primary key,
      competition_id uuid not null,
      user_id uuid,
      efootball_user_id text not null,
      whatsapp_phone text not null,
      identity_verified_at timestamptz,
      identity_verified_by uuid,
      updated_at timestamptz not null default now()
    );
    create table public.matmove_sports_applications (
      id uuid primary key,
      competition_id uuid not null,
      player_id uuid not null,
      legal_name text not null,
      phone text not null,
      whatsapp_phone text not null,
      email text not null,
      efootball_user_id text not null,
      team_name text not null,
      status text not null default 'approved',
      terms_accepted boolean not null default true,
      rules_accepted boolean not null default true,
      updated_at timestamptz not null default now()
    );
    create table public.admin_audit_logs (
      id uuid primary key default gen_random_uuid(),
      admin_id uuid not null,
      action text not null,
      resource_type text not null,
      resource_id uuid,
      metadata jsonb not null default '{}'::jsonb,
      reason text,
      created_at timestamptz not null default now()
    );
  `);
  await db.exec(migration);
  return db;
}

test('Sports player edit RPC is SECURITY DEFINER but executable only by authenticated callers', async () => {
  const db = await setup();
  try {
    const result = await db.query(`
      select p.prosecdef,
        has_function_privilege('anon', p.oid, 'EXECUTE') as anon_execute,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_execute
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = 'matmove_sports_update_player_details'
    `);
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].prosecdef, true);
    assert.equal(result.rows[0].anon_execute, false);
    assert.equal(result.rows[0].authenticated_execute, true);
  } finally {
    await db.close();
  }
});

test('Sports admin can save player registration details, audit the change and clear stale identity verification', async () => {
  const db = await setup();
  try {
    const adminId = '10000000-0000-4000-8000-000000000001';
    const playerId = '10000000-0000-4000-8000-000000000002';
    const competitionId = '20000000-0000-4000-8000-000000000001';
    const applicationId = '30000000-0000-4000-8000-000000000001';

    await db.query('insert into auth.users(id) values ($1)', [adminId]);
    await db.query('insert into public.profiles(id,display_name) values ($1,$2)', [playerId, 'Main MatMove account name']);
    await db.query(
      `insert into public.matmove_sports_players(
        id,competition_id,user_id,efootball_user_id,whatsapp_phone,identity_verified_at,identity_verified_by
      ) values ($1,$2,$3,$4,$5,now(),$6)`,
      [playerId, competitionId, playerId, 'efootball-old', '+23276000001', adminId]
    );
    await db.query(
      `insert into public.matmove_sports_applications(
        id,competition_id,player_id,legal_name,phone,whatsapp_phone,email,efootball_user_id,team_name
      ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [applicationId, competitionId, playerId, 'Old Legal Name', '+23276000001',
       '+23276000001', 'old@example.com', 'efootball-old', 'Old Team']
    );

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [adminId]);
    await db.query("select set_config('app.sports_admin','true',false)");

    const saved = await db.query(
      `select public.matmove_sports_update_player_details($1,$2,$3,$4,$5,$6,$7) as value`,
      [playerId, 'Updated Legal Name', '+23276000002', '+23276000003',
       'updated@example.com', 'efootball-new', 'Updated Team']
    );
    assert.equal(saved.rows[0].value.saved, true);
    assert.equal(saved.rows[0].value.identity_verification_reset, true);
    assert.equal(saved.rows[0].value.identity_recheck_required, true);

    const application = await db.query(
      'select legal_name,phone,whatsapp_phone,email,efootball_user_id,team_name,status,terms_accepted,rules_accepted from public.matmove_sports_applications where id=$1',
      [applicationId]
    );
    assert.deepEqual(application.rows[0], {
      legal_name: 'Updated Legal Name',
      phone: '+23276000002',
      whatsapp_phone: '+23276000003',
      email: 'updated@example.com',
      efootball_user_id: 'efootball-new',
      team_name: 'Updated Team',
      status: 'approved',
      terms_accepted: true,
      rules_accepted: true
    });

    const player = await db.query(
      'select efootball_user_id,whatsapp_phone,identity_verified_at,identity_verified_by from public.matmove_sports_players where id=$1',
      [playerId]
    );
    assert.equal(player.rows[0].efootball_user_id, 'efootball-new');
    assert.equal(player.rows[0].whatsapp_phone, '+23276000003');
    assert.equal(player.rows[0].identity_verified_at, null);
    assert.equal(player.rows[0].identity_verified_by, null);

    const profile = await db.query('select display_name from public.profiles where id=$1', [playerId]);
    assert.equal(profile.rows[0].display_name, 'Main MatMove account name');

    const audit = await db.query(
      "select action,resource_type,resource_id,metadata->>'identity_verification_reset' as identity_reset from public.admin_audit_logs where resource_id=$1",
      [playerId]
    );
    assert.equal(audit.rows.length, 1);
    assert.equal(audit.rows[0].action, 'SPORTS_UPDATE_PLAYER_DETAILS');
    assert.equal(audit.rows[0].resource_type, 'sports_player');
    assert.equal(audit.rows[0].identity_reset, 'true');
  } finally {
    await db.close();
  }
});

test('Sports player edit rejects non-Sports admins, missing applications and invalid details', async () => {
  const db = await setup();
  try {
    const adminId = '10000000-0000-4000-8000-000000000001';
    const playerId = '10000000-0000-4000-8000-000000000002';
    const competitionId = '20000000-0000-4000-8000-000000000001';
    const applicationId = '30000000-0000-4000-8000-000000000001';
    await db.query('insert into auth.users(id) values ($1)', [adminId]);
    await db.query(
      `insert into public.matmove_sports_players(id,competition_id,efootball_user_id,whatsapp_phone)
       values ($1,$2,'efootball-id','+23276000001')`,
      [playerId, competitionId]
    );
    await db.query(
      `insert into public.matmove_sports_applications(
        id,competition_id,player_id,legal_name,phone,whatsapp_phone,email,efootball_user_id,team_name
      ) values ($1,$2,$3,'Player Name','+23276000001','+23276000001','player@example.com','efootball-id','Player Team')`,
      [applicationId, competitionId, playerId]
    );
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [adminId]);
    await db.query("select set_config('app.sports_admin','false',false)");
    await assert.rejects(
      db.query(`select public.matmove_sports_update_player_details($1,'Changed Name','+23276000002','+23276000003','changed@example.com','efootball-new','New Team')`, [playerId]),
      /FORBIDDEN/
    );
    await db.query("select set_config('app.sports_admin','true',false)");
    await assert.rejects(
      db.query(`select public.matmove_sports_update_player_details($1,'Changed Name','+23276000002','+23276000003','not-an-email','efootball-new','New Team')`, [playerId]),
      /INVALID/
    );
    await assert.rejects(
      db.query(`select public.matmove_sports_update_player_details($1,'Changed Name','+23276000002','+23276000003','changed@example.com','efootball-new','New Team')`, ['90000000-0000-4000-8000-000000000001']),
      /NOT_FOUND/
    );
  } finally {
    await db.close();
  }
});
