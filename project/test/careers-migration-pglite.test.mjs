import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migrationSql = await readFile(
  new URL('../supabase/migrations/20261221155257_matmove_careers_recruitment_v1.sql', import.meta.url),
  'utf8'
);
const positionsMigrationSql = await readFile(
  new URL('../supabase/migrations/20261222142200_matmove_careers_lead_positions_v1.sql', import.meta.url),
  'utf8'
);

test('Careers migrations publish the agreed Lead roles and preserve closed historical vacancies', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create schema storage;
      create schema extensions;
      grant usage on schema public, auth, storage, extensions to anon, authenticated, service_role;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create table auth.users(id uuid primary key);
      create table public.matmove_staff_access(
        id uuid primary key references auth.users(id),
        permissions jsonb not null default '[]'::jsonb,
        is_active boolean not null default true,
        removed_at timestamptz,
        is_owner boolean not null default false
      );
      create table storage.buckets(
        id text primary key,
        name text not null,
        public boolean not null default false,
        file_size_limit bigint,
        allowed_mime_types text[]
      );
      create function extensions.gen_random_bytes(integer)
      returns bytea language sql immutable as $$
        select decode(repeat('ab', $1), 'hex')
      $$;
    `);

    // PGlite does not emulate PostgREST's NOTIFY payload; verify the
    // production migration includes it, then replay the PostgreSQL DDL.
    assert.match(migrationSql, /notify pgrst, 'reload schema'/i);
    await db.exec(migrationSql.replace(/notify pgrst, 'reload schema';/i, ''));

    // Refresh the live vacancies without renaming rows that may have
    // candidate applications linked to them.
    await db.exec(positionsMigrationSql);

    const vacancies = await db.query(`
      select title, slug, location, employment_type, status
      from public.matmove_career_vacancies
      order by slug
    `);
    assert.deepEqual(vacancies.rows, [
      { title:'Business Development & Partnerships Lead', slug:'business-development-partnerships-lead', location:'Freetown, Sierra Leone', employment_type:'Full-time', status:'open' },
      { title:'Business Operations & Customer Experience Lead', slug:'business-operations-customer-experience-lead', location:'Freetown, Sierra Leone', employment_type:'Full-time', status:'open' },
      { title:'Marketing & Customer Growth Lead', slug:'marketing-customer-growth-lead', location:'Freetown, Sierra Leone', employment_type:'Full-time', status:'open' },
      { title:'Marketing Lead', slug:'marketing-lead', location:'Freetown, Sierra Leone', employment_type:'Full-time', status:'closed' },
      { title:'Product Lead', slug:'product-lead', location:'Freetown, Sierra Leone', employment_type:'Full-time', status:'closed' },
      { title:'Sales Lead', slug:'sales-lead', location:'Freetown, Sierra Leone', employment_type:'Full-time', status:'closed' },
    ]);

    const quality = await db.query(`
      select count(*)::int as count
      from public.matmove_career_vacancies
      where status='open'
        and cardinality(responsibilities) >= 5
        and cardinality(qualifications) >= 5
        and salary_note = 'Compensation will be discussed with shortlisted candidates.'
    `);
    assert.equal(quality.rows[0].count, 3);

    const tables = await db.query(`
      select c.relname, c.relrowsecurity
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname in (
        'matmove_career_vacancies','matmove_career_applications',
        'matmove_career_application_events','matmove_career_rate_limits'
      )
      order by c.relname
    `);
    assert.equal(tables.rows.length, 4);
    assert.ok(tables.rows.every(row => row.relrowsecurity === true));

    const bucket = await db.query(`
      select public, file_size_limit, allowed_mime_types
      from storage.buckets where id='matmove-career-documents'
    `);
    assert.equal(bucket.rows.length, 1);
    assert.equal(bucket.rows[0].public, false);
    assert.equal(Number(bucket.rows[0].file_size_limit), 10485760);
    assert.deepEqual(bucket.rows[0].allowed_mime_types, [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]);

    await db.exec(`
      insert into auth.users(id) values('11111111-2222-4333-8444-555555555555');
      insert into public.matmove_staff_access(id,permissions,is_active,is_owner)
      values('11111111-2222-4333-8444-555555555555','["careers"]',true,false);
    `);
    await db.exec('set role anon');
    const visibleVacancies = await db.query('select count(*)::int as count from public.matmove_career_vacancies');
    assert.equal(visibleVacancies.rows[0].count, 3);
    await assert.rejects(
      db.query('select * from public.matmove_career_applications'),
      /permission denied/
    );
    await db.exec('reset role');

    const key='a'.repeat(64);
    const first=await db.query('select public.matmove_career_consume_rate_limit($1,2,60) as allowed',[key]);
    const second=await db.query('select public.matmove_career_consume_rate_limit($1,2,60) as allowed',[key]);
    const third=await db.query('select public.matmove_career_consume_rate_limit($1,2,60) as allowed',[key]);
    assert.equal(first.rows[0].allowed,true);
    assert.equal(second.rows[0].allowed,true);
    assert.equal(third.rows[0].allowed,false);
    const invalidKey=await db.query('select public.matmove_career_consume_rate_limit($1,2,60) as allowed',['not-a-hash']);
    const invalidLimit=await db.query('select public.matmove_career_consume_rate_limit($1,101,60) as allowed',[key]);
    assert.equal(invalidKey.rows[0].allowed,false);
    assert.equal(invalidLimit.rows[0].allowed,false);

    const permissionCheck=await db.query(
      'select public.matmove_staff_permissions_valid($1::jsonb) as valid',
      ['["careers"]']
    );
    assert.equal(permissionCheck.rows[0].valid,true);
  } finally {
    await db.close();
  }
});
