import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const initialSql = await readFile(
  new URL('../supabase/migrations/20261223224436_matmove_public_merchant_storefronts_v1.sql', import.meta.url),
  'utf8'
);
const fixSql = await readFile(
  new URL('../supabase/migrations/20261223224452_matmove_public_storefront_whatsapp_validation_fix_v1.sql', import.meta.url),
  'utf8'
);

test('merchant storefront access keeps drafts private and limits writes to the approved owner', async () => {
  const db = new PGlite();
  const ownerA = '11111111-2222-4333-8444-555555555555';
  const ownerB = '22222222-3333-4444-8555-666666666666';
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      grant usage on schema public, auth to anon, authenticated, service_role;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create table public.profiles(id uuid primary key, role text not null);
      insert into public.profiles(id,role) values
        ('${ownerA}','merchant'),
        ('${ownerB}','merchant');
      create function public.matmove_catalog_is_merchant()
      returns boolean language sql stable security definer
      set search_path = pg_catalog, public
      as $$
        select exists(
          select 1 from public.profiles
          where id=(select auth.uid()) and role='merchant'
        )
      $$;
      grant execute on function auth.uid() to anon, authenticated, service_role;
      grant execute on function public.matmove_catalog_is_merchant() to authenticated;
    `);
    assert.match(initialSql, /alter table public\.merchant_storefronts enable row level security/i);
    assert.match(initialSql, /grant select on table public\.merchant_storefronts to anon, authenticated/i);
    assert.match(initialSql, /grant insert, update on table public\.merchant_storefronts to authenticated/i);
    assert.match(initialSql, /matmove_storefront_public_read/i);
    assert.match(initialSql, /matmove_storefront_owner_update/i);
    assert.match(fixSql, /merchant_storefronts_whatsapp_format/i);
    await db.exec(initialSql.replace(/notify pgrst, 'reload schema';/ig, ''));
    await db.exec(fixSql.replace(/notify pgrst, 'reload schema';/ig, ''));

    await db.exec(`
      insert into public.merchant_storefronts(merchant_id,slug,display_name,is_published)
      values
        ('${ownerA}','alpha-shop','Alpha Shop',false),
        ('${ownerB}','beta-shop','Beta Shop',true);
    `);
    const rls = await db.query(`
      select c.relrowsecurity
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname='merchant_storefronts'
    `);
    assert.equal(rls.rows[0].relrowsecurity, true);

    await db.exec('set role anon');
    const anonymousRows = await db.query('select slug from public.merchant_storefronts order by slug');
    assert.deepEqual(anonymousRows.rows, [{slug:'beta-shop'}]);
    await assert.rejects(
      db.query(`insert into public.merchant_storefronts(merchant_id,slug,display_name) values ('${ownerA}','anon-shop','Anon Shop')`),
      /permission denied/i
    );
    await db.exec('reset role');

    await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${ownerA}',false);`);
    const ownerRows = await db.query('select slug from public.merchant_storefronts order by slug');
    assert.deepEqual(ownerRows.rows, [{slug:'alpha-shop'}, {slug:'beta-shop'}]);
    const published = await db.query(`
      update public.merchant_storefronts set is_published=true
      where merchant_id='${ownerA}' returning slug,is_published
    `);
    assert.deepEqual(published.rows, [{slug:'alpha-shop',is_published:true}]);
    const blocked = await db.query(`
      update public.merchant_storefronts set is_published=false
      where merchant_id='${ownerB}' returning slug
    `);
    assert.equal(blocked.rows.length, 0);

    const validPhone = await db.query(`
      update public.merchant_storefronts set whatsapp_number='+23276123456'
      where merchant_id='${ownerA}' returning whatsapp_number
    `);
    assert.deepEqual(validPhone.rows, [{whatsapp_number:'+23276123456'}]);
    await assert.rejects(
      db.query(`insert into public.merchant_storefronts(merchant_id,slug,display_name) values ('${ownerB}','wrong-owner','Wrong Owner')`),
      /row-level security/i
    );
    await assert.rejects(
      db.query(`insert into public.merchant_storefronts(merchant_id,slug,display_name,whatsapp_number) values ('${ownerA}','bad-phone','Bad Phone','232760000000')`),
      /check constraint/i
    );
    await db.exec('reset role');

    const privileges = await db.query(`
      select
        has_table_privilege('anon','public.merchant_storefronts','select') as anon_select,
        has_table_privilege('anon','public.merchant_storefronts','insert') as anon_insert,
        has_table_privilege('authenticated','public.merchant_storefronts','delete') as auth_delete
    `);
    assert.deepEqual(privileges.rows[0], {anon_select:true,anon_insert:false,auth_delete:false});
  } finally {
    await db.close();
  }
});
