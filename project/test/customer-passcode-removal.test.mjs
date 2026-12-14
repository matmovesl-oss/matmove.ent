import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migration = await readFile(
  new URL('../supabase/migrations/20261214160000_matmove_remove_customer_passcode_v1.sql', import.meta.url),
  'utf8'
);

test('retired customer passcode database objects are removed without touching identity, KYC or wallet data', async () => {
  const pg = new PGlite();
  try {
    await pg.exec(`
      create table public.profiles (
        id uuid primary key,
        role text not null,
        passcode text,
        kyc_status text not null,
        full_name text
      );
      insert into public.profiles values
        ('11111111-1111-4111-8111-111111111111','rider','123456','approved','Existing Customer');

      create table public.wallets (
        id uuid primary key,
        user_id uuid not null,
        balance numeric not null
      );
      insert into public.wallets values
        ('22222222-2222-4222-8222-222222222222',
         '11111111-1111-4111-8111-111111111111',42.50);

      create table public.matmove_customer_passcodes (
        user_id uuid primary key,
        pin_hash text,
        digits smallint,
        failures integer,
        blocked_until timestamptz,
        recovery_session_id uuid,
        app_lock_enabled boolean
      );

      create function public.matmove_deny_plaintext_passcode()
      returns trigger language plpgsql as $fn$ begin return new; end $fn$;
      create trigger matmove_deny_plaintext_passcode
      before update of passcode on public.profiles
      for each row execute function public.matmove_deny_plaintext_passcode();

      create function public.matmove_customer_passcode_lock_lifecycle()
      returns trigger language plpgsql as $fn$ begin return new; end $fn$;
      create trigger matmove_customer_passcode_lock_lifecycle
      before update of pin_hash on public.matmove_customer_passcodes
      for each row execute function public.matmove_customer_passcode_lock_lifecycle();

      create function public.matmove_customer_passcode(text,text,text)
      returns jsonb language sql as $fn$ select '{}'::jsonb $fn$;
      create function public.matmove_customer_passcode_app_lock_status()
      returns jsonb language sql as $fn$ select '{}'::jsonb $fn$;
      create function public.matmove_customer_passcode_app_lock_set(boolean,text)
      returns jsonb language sql as $fn$ select '{}'::jsonb $fn$;
      create function public.matmove_pin_crypt(text,text)
      returns text language sql as $fn$ select 'legacy-hash'::text $fn$;
    `);

    await pg.exec(migration);

    assert.equal((await pg.query("select to_regclass('public.matmove_customer_passcodes') as object")).rows[0].object, null);
    for (const signature of [
      'public.matmove_customer_passcode(text,text,text)',
      'public.matmove_customer_passcode_app_lock_status()',
      'public.matmove_customer_passcode_app_lock_set(boolean,text)',
      'public.matmove_customer_passcode_lock_lifecycle()',
      'public.matmove_deny_plaintext_passcode()',
      'public.matmove_pin_crypt(text,text)',
    ]) {
      const result = await pg.query('select to_regprocedure($1) as object', [signature]);
      assert.equal(result.rows[0].object, null, `${signature} must be removed`);
    }

    const profileColumns = await pg.query(
      "select column_name from information_schema.columns where table_schema='public' and table_name='profiles'"
    );
    assert.equal(profileColumns.rows.some(row => row.column_name === 'passcode'), false);

    const profile = (await pg.query(
      "select id,role,kyc_status,full_name from public.profiles where id='11111111-1111-4111-8111-111111111111'"
    )).rows[0];
    assert.deepEqual(profile, {
      id: '11111111-1111-4111-8111-111111111111',
      role: 'rider',
      kyc_status: 'approved',
      full_name: 'Existing Customer',
    });

    const wallet = (await pg.query('select balance from public.wallets')).rows[0];
    assert.equal(wallet.balance, '42.50');

    // The migration is safe to re-run and leaves the unrelated profile/wallet data intact.
    await pg.exec(migration);
    assert.equal((await pg.query('select count(*)::int as count from public.profiles')).rows[0].count, 1);
    assert.equal((await pg.query('select balance from public.wallets')).rows[0].balance, '42.50');
  } finally {
    await pg.close();
  }
});

test('customer sign-in keeps password and device passkeys but contains no passcode feature or recovery hooks', async () => {
  const paths = [
    '../src/App.tsx',
    '../src/pages/AuthPages.tsx',
    '../src/pages/PasswordPages.tsx',
    '../src/pages/UpdatePassword.tsx',
    '../src/context/AuthContext.tsx',
    '../src/components/AccountProfile.tsx',
    '../src/services/authService.ts',
    '../api/get-live-wallet.js',
  ];
  const sources = await Promise.all(paths.map(path => readFile(new URL(path, import.meta.url), 'utf8')));
  for (let i = 0; i < sources.length; i++) {
    assert.doesNotMatch(sources[i], /passcode|matmove_customer_passcode|app_lock_enabled/i, paths[i]);
  }

  const [auth, profile] = [sources[1], sources[5]];
  assert.match(auth, /Sign in with a passkey/);
  assert.match(auth, /<span>Password<\/span>/);
  assert.match(auth, /Forgot password\?/);
  assert.match(profile, /registerPasskey/);
  assert.match(profile, /passkey\.list/);
  assert.match(profile, /passkey\.delete/);
});
