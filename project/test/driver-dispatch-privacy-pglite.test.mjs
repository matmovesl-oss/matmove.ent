import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const driver = '11111111-1111-4111-8111-111111111111';
const rider = '22222222-2222-4222-8222-222222222222';
const otherDriver = '33333333-3333-4333-8333-333333333333';
const openBooking = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const assignedBooking = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const otherBooking = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const excludedBooking = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

test('driver dispatch RPC returns minimal open request data while bookings RLS hides other riders', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      create table public.bookings (
        id uuid primary key, rider_id uuid not null, driver_id uuid, status text not null,
        service_type text, pickup_location text, destination_location text, fare_amount numeric,
        created_at timestamptz default now(), vehicle_type text, scheduled_time timestamptz,
        payment_method text, matmove_fare_version integer, matmove_excluded_driver_ids uuid[],
        passenger_name text
      );
      alter table public.bookings enable row level security;
      create table public.matmove_driver_presence (driver_id uuid primary key, is_online boolean not null, last_seen_at timestamptz not null);
      insert into public.bookings
        (id,rider_id,driver_id,status,service_type,pickup_location,destination_location,fare_amount,vehicle_type,payment_method,matmove_excluded_driver_ids,passenger_name)
      values
        ('${openBooking}','${rider}',null,'pending','ride','Pickup A','Dropoff A',100,'car','cash',array[]::uuid[],'Private Rider A'),
        ('${assignedBooking}','${rider}','${driver}','accepted','ride','Pickup B','Dropoff B',120,'car','cash',array[]::uuid[],'Private Rider A'),
        ('${otherBooking}','${rider}','${otherDriver}','accepted','ride','Pickup C','Dropoff C',130,'car','digital',array[]::uuid[],'Private Rider A'),
        ('${excludedBooking}','${rider}',null,'pending','ride','Pickup D','Dropoff D',140,'car','cash',array['${driver}']::uuid[],'Private Rider A');
      insert into public.matmove_driver_presence(driver_id,is_online,last_seen_at) values ('${driver}',true,now());
      create function public.matmove_preferences_role(p_user_id uuid) returns text
      language plpgsql stable as $$
      begin
        if auth.uid() is null or auth.uid() is distinct from p_user_id then raise exception 'AUTH'; end if;
        return 'driver';
      end $$;
      create function public.matmove_driver_radar_visible(p_rider uuid,p_driver uuid,p_status text)
      returns boolean language sql stable as $$
        select p_driver is null and p_rider is distinct from auth.uid()
          and p_status in ('pending','pending_admin')
      $$;
      create function public.matmove_admin_any(p_permissions text[]) returns boolean
      language sql stable as $$ select false $$;
      create function public.matmove_admin_can(p_permission text) returns boolean
      language sql stable as $$ select false $$;
      grant usage on schema public, auth to authenticated;
      grant select, update on public.bookings to authenticated;
    `);

    const rpcMigration = await readFile(
      new URL('../supabase/migrations/20261207203000_matmove_driver_dispatch_rpc_privacy_v1.sql', import.meta.url),
      'utf8'
    );
    const lockdownMigration = await readFile(
      new URL('../supabase/migrations/20261207204000_matmove_driver_dispatch_rls_lockdown_v1.sql', import.meta.url),
      'utf8'
    );
    await db.exec(rpcMigration);
    await db.exec(lockdownMigration);
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [driver]);
    await db.exec('set role authenticated');

    const direct = await db.query('select id, passenger_name from public.bookings order by id');
    assert.deepEqual(direct.rows.map(row => row.id), [assignedBooking]);
    assert.equal(direct.rows[0].passenger_name, 'Private Rider A');
    const tamper = await db.query("update public.bookings set passenger_name='Driver tampered' where id=$1 returning id", [openBooking]);
    assert.equal(tamper.rows.length, 0);
    const assignedTamper = await db.query("update public.bookings set passenger_name='Driver tampered' where id=$1 returning id", [assignedBooking]);
    assert.equal(assignedTamper.rows.length, 0);

    const rpc = await db.query('select public.matmove_driver_dispatch_requests() as requests');
    const requests = rpc.rows[0].requests;
    assert.equal(requests.length, 2);
    const open = requests.find(row => row.id === openBooking);
    const assigned = requests.find(row => row.id === assignedBooking);
    assert.ok(open);
    assert.ok(assigned);
    assert.equal(requests.some(row => row.id === otherBooking), false);
    assert.equal(requests.some(row => row.id === excludedBooking), false);
    assert.equal((await db.query("select has_function_privilege('anon', 'public.matmove_driver_dispatch_requests()', 'EXECUTE') as allowed")).rows[0].allowed, false);
    assert.equal(open.payment_method, null);
    assert.equal(open.fare_negotiation_allowed, false);
    assert.equal(open.passenger_name, undefined);
    assert.equal(open.rider_id, undefined);
    assert.equal(open.matmove_excluded_driver_ids, undefined);
    assert.equal(assigned.payment_method, 'cash');
    assert.equal(assigned.driver_id, driver);

    await db.exec('reset role');
    await db.query('update public.matmove_driver_presence set is_online=false where driver_id=$1', [driver]);
    await db.exec('set role authenticated');
    const offlineRpc = await db.query('select public.matmove_driver_dispatch_requests() as requests');
    assert.equal(offlineRpc.rows[0].requests.length, 1);
    assert.equal(offlineRpc.rows[0].requests[0].id, assignedBooking);

    await db.exec('reset role');
    await db.query("update public.matmove_driver_presence set is_online=true,last_seen_at=now()-interval '46 seconds' where driver_id=$1", [driver]);
    await db.exec('set role authenticated');
    const staleRpc = await db.query('select public.matmove_driver_dispatch_requests() as requests');
    assert.equal(staleRpc.rows[0].requests.length, 1);
    assert.equal(staleRpc.rows[0].requests[0].id, assignedBooking);
  } finally {
    await db.close();
  }
});
