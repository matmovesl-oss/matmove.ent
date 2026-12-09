import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

const migrationSql = () => readFile(
  new URL('../supabase/migrations/20261209135000_matmove_kyc_draft_private_id_sanitization_v1.sql', import.meta.url),
  'utf8',
);

async function fixture() {
  const pg = new PGlite();
  const user = '11111111-1111-4111-8111-111111111111';
  await pg.exec(`
    create schema auth;
    create type public.user_role as enum ('rider','driver','merchant');
    create table public.profiles (
      id uuid primary key,
      role text not null,
      kyc_status text not null default 'draft'
    );
    create table public.user_roles (
      profile_id uuid not null,
      role text not null
    );
    create table public.kyc_submissions (
      id uuid primary key default gen_random_uuid(),
      profile_id uuid not null,
      target_role public.user_role not null,
      status text not null,
      created_at timestamptz not null default now()
    );
    create table public.matmove_kyc_drafts (
      user_id uuid not null,
      target_role public.user_role not null,
      payload jsonb not null,
      step text not null,
      version bigint not null,
      updated_at timestamptz not null,
      primary key (user_id, target_role)
    );
    create function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function public.matmove_customer_me() returns jsonb
      language sql stable
      as $$ select '{}'::jsonb $$;
    insert into public.profiles(id, role, kyc_status) values ('${user}', 'rider', 'draft');
    insert into public.user_roles(profile_id, role) values ('${user}', 'rider');
    insert into public.matmove_kyc_drafts(user_id, target_role, payload, step, version, updated_at)
    values (
      '${user}',
      'rider',
      '{
        "ob_role": "rider",
        "ob_identity": {
          "fullName": "Test Customer",
          "idNumber": "legacy-value-a",
          "nationalId": "legacy-value-b",
          "national_id": "legacy-value-c",
          "nin": "legacy-value-d"
        },
        "ob_personal": {"country": "Sierra Leone"}
      }'::jsonb,
      'identity',
      8,
      '2026-12-01T10:00:00Z'
    );
  `);
  return {pg,user};
}

test('KYC draft migration scrubs existing legacy identity keys and preserves unrelated draft data/version', async () => {
  const {pg,user}=await fixture();
  try {
    await pg.exec(await migrationSql());
    const result=await pg.query(
      `select payload, step, version, updated_at
       from public.matmove_kyc_drafts
       where user_id = $1 and target_role = 'rider'`,
      [user],
    );
    assert.equal(result.rows.length,1);
    const row=result.rows[0];
    const identity=row.payload.ob_identity;
    for(const key of ['idNumber','nationalId','national_id','nin']) assert.equal(Object.hasOwn(identity,key),false);
    assert.equal(identity.fullName,'Test Customer');
    assert.deepEqual(row.payload.ob_personal,{country:'Sierra Leone'});
    assert.equal(row.step,'identity');
    assert.equal(Number(row.version),8);
    assert.equal(new Date(row.updated_at).toISOString(),'2026-12-01T10:00:00.000Z');
  } finally {
    await pg.close();
  }
});

test('KYC draft RPC strips legacy identity keys from every later save, including old clients', async () => {
  const {pg,user}=await fixture();
  try {
    await pg.exec(await migrationSql());
    await pg.query(`select set_config('request.jwt.claim.sub', $1, false)`,[user]);
    const incoming={
      ob_identity:{
        fullName:'Test Customer Updated',
        idNumber:'legacy-value-e',
        nationalId:'legacy-value-f',
        national_id:'legacy-value-g',
        nin:'legacy-value-h',
        dateOfBirth:'1990-01-01'
      },
      ob_personal:{country:'Sierra Leone'}
    };
    const saved=await pg.query(
      'select public.matmove_save_kyc_draft($1,$2,$3::jsonb,$4) as result',
      [8,'identity',JSON.stringify(incoming),'rider'],
    );
    assert.equal(Number(saved.rows[0].result.version),9);
    const result=await pg.query(
      `select payload, version from public.matmove_kyc_drafts
       where user_id = $1 and target_role = 'rider'`,
      [user],
    );
    const identity=result.rows[0].payload.ob_identity;
    for(const key of ['idNumber','nationalId','national_id','nin']) assert.equal(Object.hasOwn(identity,key),false);
    assert.equal(identity.fullName,'Test Customer Updated');
    assert.equal(identity.dateOfBirth,'1990-01-01');
    assert.equal(result.rows[0].payload.ob_role,'rider');
    assert.equal(Number(result.rows[0].version),9);
  } finally {
    await pg.close();
  }
});
