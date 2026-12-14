import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const driverId = '30000000-0000-4000-8000-000000000001';
const adminId = '30000000-0000-4000-8000-000000000002';
const bookingId = '30000000-0000-4000-8000-000000000003';
const sleWalletId = '30000000-0000-4000-8000-000000000004';
const usdWalletId = '30000000-0000-4000-8000-000000000005';

async function makeDb({
  profileFrozen = false,
  sleFrozen = false,
  usdFrozen = false,
  kycStatus = 'approved',
  accountId = 'fac-driver',
  duplicateSleWallet = false
} = {}) {
  const db = new PGlite();

  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;

    create function auth.uid() returns uuid
    language sql stable
    as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;

    create function public.matmove_admin_can(text) returns boolean
    language sql stable
    as $$ select true $$;

    create table public.profiles (
      id uuid primary key,
      role text,
      kyc_status text,
      is_wallet_frozen boolean not null default false
    );

    create table public.wallets (
      id uuid primary key,
      user_id uuid not null,
      currency text not null,
      monime_account_id text,
      metadata jsonb not null default '{}'::jsonb,
      is_frozen boolean default false
    );

    create table public.bookings (
      id uuid primary key,
      driver_id uuid
    );

    create table public.ride_payments (
      booking_id uuid primary key,
      payer_id uuid not null,
      driver_id uuid not null,
      state text not null,
      fare_minor bigint not null,
      driver_minor bigint not null,
      escrow_account text not null,
      driver_account text not null
    );

    create table public.ride_payment_transfers (
      booking_id uuid not null,
      kind text not null,
      amount_minor bigint not null default 8500,
      source_account text not null default 'fac-escrow',
      destination_account text not null default 'fac-driver',
      request_key text not null default gen_random_uuid()::text,
      provider_id text,
      status text not null default 'ready',
      attempted_at timestamptz,
      error text,
      updated_at timestamptz not null default now(),
      primary key (booking_id, kind)
    );

    create table public.matmove_staff_audit (
      id bigint generated always as identity primary key,
      actor_id uuid not null,
      target_id uuid not null,
      action text not null,
      details jsonb not null,
      created_at timestamptz not null default now()
    );

    create table public.admin_audit_logs (
      id uuid primary key default gen_random_uuid(),
      admin_id uuid not null,
      action text not null,
      resource_type text not null,
      resource_id uuid,
      target_profile_id uuid,
      before_data jsonb,
      after_data jsonb,
      reason text,
      metadata jsonb not null default '{}'::jsonb,
      created_at timestamptz not null default now()
    );
  `);

  // Model the current Production ACLs before CREATE OR REPLACE. The migration
  // must preserve the service_role-only claim and the two authenticated Admin
  // functions rather than accidentally granting PUBLIC execution.
  await db.exec(`
    create function public.claim_ride_transfer(p_booking_id uuid, p_kind text)
    returns jsonb language sql
    as 'select null::jsonb';

    create function public.matmove_admin_set_wallet_frozen(
      p_wallet_id uuid, p_is_frozen boolean, p_reason text
    ) returns jsonb language sql security definer
    as 'select ''{}''::jsonb';

    create function public.admin_set_wallet_active(
      p_wallet_id uuid, p_is_active boolean, p_reason text
    ) returns jsonb language sql security definer
    as 'select ''{}''::jsonb';

    revoke all on function public.claim_ride_transfer(uuid, text)
      from PUBLIC, anon, authenticated;
    grant execute on function public.claim_ride_transfer(uuid, text)
      to service_role;

    revoke all on function public.matmove_admin_set_wallet_frozen(uuid, boolean, text)
      from PUBLIC, anon;
    grant execute on function public.matmove_admin_set_wallet_frozen(uuid, boolean, text)
      to authenticated, service_role;

    revoke all on function public.admin_set_wallet_active(uuid, boolean, text)
      from PUBLIC, anon;
    grant execute on function public.admin_set_wallet_active(uuid, boolean, text)
      to authenticated, service_role;
  `);

  const draft = await readFile(
    new URL('../supabase/migrations/20261213174511_matmove_ride_payout_freeze_serialization_v1.sql', import.meta.url),
    'utf8'
  );
  await db.exec(draft);

  await db.query(
    'insert into public.profiles(id, role, kyc_status, is_wallet_frozen) values($1, $2, $3, $4)',
    [driverId, 'driver', kycStatus, profileFrozen]
  );
  await db.query(
    'insert into public.wallets(id, user_id, currency, monime_account_id, is_frozen) values($1, $2, $3, $4, $5)',
    [sleWalletId, driverId, 'SLE', accountId, sleFrozen]
  );
  await db.query(
    'insert into public.wallets(id, user_id, currency, monime_account_id, is_frozen) values($1, $2, $3, $4, $5)',
    [usdWalletId, driverId, 'USD', 'fac-driver-usd', usdFrozen]
  );
  if (duplicateSleWallet) {
    await db.query(
      "insert into public.wallets(id, user_id, currency, monime_account_id) values($1, $2, 'SLE', 'fac-driver-duplicate')",
      ['30000000-0000-4000-8000-000000000006', driverId]
    );
  }

  await db.query('insert into public.bookings(id, driver_id) values($1, $2)', [bookingId, driverId]);
  await db.query(
    'insert into public.ride_payments(booking_id, payer_id, driver_id, state, fare_minor, driver_minor, escrow_account, driver_account) values($1, $2, $3, $4, $5, $6, $7, $8)',
    [bookingId, adminId, driverId, 'releasing', 10000, 8500, 'fac-escrow', 'fac-driver']
  );
  await db.query(
    "insert into public.ride_payment_transfers(booking_id, kind, status) values($1, 'driver', 'ready')",
    [bookingId]
  );

  return db;
}

async function claimDriver(db) {
  const result = await db.query(
    "select public.claim_ride_transfer($1, 'driver') as result",
    [bookingId]
  );
  return result.rows[0].result;
}

async function adminCall(db, sql, args) {
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [adminId]);
  await db.exec('set role authenticated');
  try {
    return await db.query(sql, args);
  } finally {
    await db.exec('reset role');
  }
}

async function getWallet(db, walletId) {
  return (await db.query('select * from public.wallets where id = $1', [walletId])).rows[0];
}

async function getProfile(db) {
  return (await db.query('select * from public.profiles where id = $1', [driverId])).rows[0];
}

async function getLeg(db) {
  return (await db.query(
    "select * from public.ride_payment_transfers where booking_id = $1 and kind = 'driver'",
    [bookingId]
  )).rows[0];
}

test('driver payout claim marks its leg attempted only after the linked SLE wallet is verified', async () => {
  const db = await makeDb();
  try {
    const claimed = await claimDriver(db);
    assert.equal(claimed.can_create, true);
    assert.equal(claimed.status, 'pending');
    assert.ok(claimed.attempted_at);
    assert.equal((await getLeg(db)).status, 'pending');
  } finally {
    await db.close();
  }
});

test('a frozen driver profile blocks claim before the transfer leg is attempted', async () => {
  const db = await makeDb({ profileFrozen: true });
  try {
    await assert.rejects(() => claimDriver(db), /FORBIDDEN: Driver approval and an unfrozen profile/);
    const leg = await getLeg(db);
    assert.equal(leg.status, 'ready');
    assert.equal(leg.attempted_at, null);
  } finally {
    await db.close();
  }
});

test('a frozen driver SLE wallet blocks claim and leaves the transfer leg ready', async () => {
  const db = await makeDb({ sleFrozen: true });
  try {
    await assert.rejects(() => claimDriver(db), /FORBIDDEN: The driver SLE wallet is frozen/);
    const leg = await getLeg(db);
    assert.equal(leg.status, 'ready');
    assert.equal(leg.attempted_at, null);
  } finally {
    await db.close();
  }
});

test('driver claim rejects a missing exact account link or multiple SLE wallets', async t => {
  await t.test('account link mismatch', async () => {
    const db = await makeDb({ accountId: 'fac-wrong-account' });
    try {
      await assert.rejects(() => claimDriver(db), /ACCOUNT_CHANGED: The stored driver SLE account link/);
      assert.equal((await getLeg(db)).attempted_at, null);
    } finally {
      await db.close();
    }
  });

  await t.test('more than one SLE wallet', async () => {
    const db = await makeDb({ duplicateSleWallet: true });
    try {
      await assert.rejects(() => claimDriver(db), /ACCOUNT_CHANGED: A unique SLE driver wallet/);
      assert.equal((await getLeg(db)).attempted_at, null);
    } finally {
      await db.close();
    }
  });
});

test('Admin wallet freeze refuses an attempted payout until it is terminal', async t => {
  for (const freezePath of ['matmove_admin_set_wallet_frozen', 'admin_set_wallet_active']) {
    await t.test(freezePath, async () => {
      const db = await makeDb();
      try {
        await claimDriver(db);

        const invokeFreeze = () => freezePath === 'matmove_admin_set_wallet_frozen'
          ? adminCall(
              db,
              'select public.matmove_admin_set_wallet_frozen($1, true, $2) as result',
              [sleWalletId, 'risk review']
            )
          : adminCall(
              db,
              'select public.admin_set_wallet_active($1, false, $2) as result',
              [sleWalletId, 'risk review']
            );

        await assert.rejects(invokeFreeze, /PAYOUT_RECONCILIATION_REQUIRED/);
        assert.equal((await getWallet(db, sleWalletId)).is_frozen, false);
        assert.equal((await getProfile(db)).is_wallet_frozen, false);

        await db.query(
          "update public.ride_payment_transfers set status = 'completed' where booking_id = $1 and kind = 'driver'",
          [bookingId]
        );
        await invokeFreeze();

        assert.equal((await getWallet(db, sleWalletId)).is_frozen, true);
        assert.equal((await getProfile(db)).is_wallet_frozen, true);
      } finally {
        await db.close();
      }
    });
  }
});

test('freeze-first ordering blocks a later payout claim', async () => {
  const db = await makeDb();
  try {
    await adminCall(
      db,
      'select public.matmove_admin_set_wallet_frozen($1, true, $2)',
      [sleWalletId, 'risk review']
    );

    await assert.rejects(() => claimDriver(db), /FORBIDDEN/);
    assert.equal((await getLeg(db)).status, 'ready');
    assert.equal((await getLeg(db)).attempted_at, null);
  } finally {
    await db.close();
  }
});

test('freezing a different currency updates the aggregate profile flag and blocks driver payout', async () => {
  const db = await makeDb();
  try {
    await adminCall(
      db,
      'select public.admin_set_wallet_active($1, false, $2)',
      [usdWalletId, 'risk review']
    );

    assert.equal((await getWallet(db, sleWalletId)).is_frozen, false);
    assert.equal((await getProfile(db)).is_wallet_frozen, true);
    await assert.rejects(() => claimDriver(db), /FORBIDDEN/);

    await adminCall(
      db,
      'select public.admin_set_wallet_active($1, true, $2)',
      [usdWalletId, 'risk cleared']
    );
    assert.equal((await getProfile(db)).is_wallet_frozen, false);

    const claimed = await claimDriver(db);
    assert.equal(claimed.can_create, true);
  } finally {
    await db.close();
  }
});

test('both Admin freeze paths allow completed and failed driver legs', async t => {
  for (const status of ['completed', 'failed']) {
    await t.test(status, async () => {
      const db = await makeDb();
      try {
        await db.query(
          "update public.ride_payment_transfers set status = $1, attempted_at = now() where booking_id = $2 and kind = 'driver'",
          [status, bookingId]
        );
        await adminCall(
          db,
          'select public.matmove_admin_set_wallet_frozen($1, true, $2)',
          [sleWalletId, 'risk review']
        );
        assert.equal((await getWallet(db, sleWalletId)).is_frozen, true);
      } finally {
        await db.close();
      }
    });
  }
});

test('driver claim rejects tampered source, destination or normal release amount', async t => {
  const mutations = [
    ['source_account', 'fac-attacker'],
    ['destination_account', 'fac-attacker'],
    ['amount_minor', 100]
  ];

  for (const [column, value] of mutations) {
    await t.test(column, async () => {
      const db = await makeDb();
      try {
        await db.query(
          `update public.ride_payment_transfers set ${column} = $1 where booking_id = $2 and kind = 'driver'`,
          [value, bookingId]
        );
        await assert.rejects(
          () => claimDriver(db),
          /ACCOUNT_CHANGED: Driver transfer amount or financial-account pair/
        );
        assert.equal((await getLeg(db)).attempted_at, null);
      } finally {
        await db.close();
      }
    });
  }
});

test('refund driver-award leg must match the approved 5% fare split', async () => {
  const db = await makeDb();
  try {
    await db.query("update public.ride_payments set state = 'refunding' where booking_id = $1", [bookingId]);
    await db.query(
      "update public.ride_payment_transfers set amount_minor = 500 where booking_id = $1 and kind = 'driver'",
      [bookingId]
    );
    const claimed = await claimDriver(db);
    assert.equal(claimed.can_create, true);
    assert.equal(claimed.status, 'pending');
  } finally {
    await db.close();
  }
});

test('refund driver-award claim rejects a tampered amount outside the 5% fare split', async () => {
  const db = await makeDb();
  try {
    await db.query("update public.ride_payments set state = 'refunding' where booking_id = $1", [bookingId]);
    await db.query(
      "update public.ride_payment_transfers set amount_minor = 501 where booking_id = $1 and kind = 'driver'",
      [bookingId]
    );
    await assert.rejects(
      () => claimDriver(db),
      /ACCOUNT_CHANGED: Driver transfer amount or financial-account pair/
    );
    assert.equal((await getLeg(db)).attempted_at, null);
  } finally {
    await db.close();
  }
});

test('function security modes and execution grants remain unchanged', async () => {
  const db = await makeDb();
  try {
    const result = await db.query(`
      select
        p.proname,
        p.prosecdef,
        has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_exec,
        has_function_privilege('service_role', p.oid, 'EXECUTE') as service_exec
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname in (
          'claim_ride_transfer',
          'matmove_admin_set_wallet_frozen',
          'admin_set_wallet_active'
        )
      order by p.proname
    `);
    const byName = Object.fromEntries(result.rows.map(row => [row.proname, row]));

    assert.equal(byName.claim_ride_transfer.prosecdef, false);
    assert.equal(byName.claim_ride_transfer.anon_exec, false);
    assert.equal(byName.claim_ride_transfer.authenticated_exec, false);
    assert.equal(byName.claim_ride_transfer.service_exec, true);

    for (const name of ['matmove_admin_set_wallet_frozen', 'admin_set_wallet_active']) {
      assert.equal(byName[name].prosecdef, true);
      assert.equal(byName[name].anon_exec, false);
      assert.equal(byName[name].authenticated_exec, true);
      assert.equal(byName[name].service_exec, true);
    }
  } finally {
    await db.close();
  }
});
