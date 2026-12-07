import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('trip contact RPC isolates accounts and hides open-dispatch contacts and payment details', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;

      create table public.profiles (
        id uuid primary key,
        role text not null,
        full_name text,
        first_name text,
        last_name text,
        business_name text,
        phone text,
        phone_number text,
        vehicle_type text
      );
      create table public.bookings (
        id uuid primary key,
        rider_id uuid not null,
        driver_id uuid,
        status text not null,
        created_at timestamptz not null default now(),
        payment_method text not null
      );
      create table public.matmove_cash_ride_payments (
        booking_id uuid primary key,
        status text not null
      );
      create table public.ride_payments (
        booking_id uuid primary key,
        state text not null
      );

      create function public.matmove_preferences_role(p_user_id uuid)
      returns text language plpgsql stable security definer set search_path=pg_catalog,public as $$
      declare v_role text;
      begin
        if auth.uid() is null or auth.uid() is distinct from p_user_id then
          raise exception 'AUTH: identity mismatch';
        end if;
        select role into v_role from public.profiles where id=auth.uid();
        return v_role;
      end;
      $$;

      create function public.matmove_driver_radar_visible(p_rider uuid,p_driver uuid,p_status text)
      returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
        select exists(select 1 from public.profiles where id=auth.uid() and role='driver')
          and p_driver is null and p_rider is distinct from auth.uid()
          and p_status in ('pending','pending_admin')
      $$;

      create function public.matmove_trip_contact_cards(p_booking_ids uuid[])
      returns jsonb language sql security definer as $$ select '[]'::jsonb $$;
      grant execute on function public.matmove_trip_contact_cards(uuid[]) to authenticated;
    `);

    const migration = await readFile(new URL('../supabase/migrations/20261207183000_matmove_trip_contact_privacy_v1.sql', import.meta.url), 'utf8');
    await db.exec(migration);

    const riderA = '10000000-0000-4000-8000-000000000001';
    const riderB = '10000000-0000-4000-8000-000000000002';
    const driverA = '20000000-0000-4000-8000-000000000001';
    const assignedBooking = '30000000-0000-4000-8000-000000000001';
    const openBooking = '30000000-0000-4000-8000-000000000002';

    await db.query(
      `insert into public.profiles(id,role,full_name,phone,vehicle_type) values
       ($1,'rider','Rider A','+23211111111',null),
       ($2,'rider','Rider B','+23222222222',null),
       ($3,'driver','Driver A','+23233333333','car')`,
      [riderA,riderB,driverA]
    );
    await db.query(
      `insert into public.bookings(id,rider_id,driver_id,status,payment_method) values
       ($1,$2,$3,'accepted','digital'),
       ($4,$5,null,'pending','cash')`,
      [assignedBooking,riderA,driverA,openBooking,riderB]
    );
    await db.query(
      `insert into public.ride_payments(booking_id,state) values($1,'settled')`,
      [assignedBooking]
    );
    await db.query(
      `insert into public.matmove_cash_ride_payments(booking_id,status) values($1,'fee_reserved')`,
      [openBooking]
    );

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [driverA]);
    const openForDriver = await db.query(
      'select public.matmove_trip_contact_cards_safe($1::uuid[]) as result',
      [[openBooking]]
    );
    const openCard = openForDriver.rows[0].result[0];
    assert.equal(openCard.rider, null);
    assert.equal(openCard.driver, null);
    assert.equal(openCard.payment, null);

    const assignedForDriver = await db.query(
      'select public.matmove_trip_contact_cards_safe($1::uuid[]) as result',
      [[assignedBooking]]
    );
    assert.equal(assignedForDriver.rows[0].result[0].rider.full_name, 'Rider A');
    assert.equal(assignedForDriver.rows[0].result[0].rider.phone, '+23211111111');
    assert.equal(assignedForDriver.rows[0].result[0].driver.full_name, 'Driver A');
    assert.equal(assignedForDriver.rows[0].result[0].payment.status, 'settled');

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [riderA]);
    const ownForRider = await db.query(
      'select public.matmove_trip_contact_cards_safe($1::uuid[]) as result',
      [[assignedBooking]]
    );
    assert.equal(ownForRider.rows[0].result[0].rider.full_name, 'Rider A');

    const otherForRider = await db.query(
      'select public.matmove_trip_contact_cards_safe($1::uuid[]) as result',
      [[openBooking]]
    );
    assert.deepEqual(otherForRider.rows[0].result, []);

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [riderB]);
    const ownOpenForRider = await db.query(
      'select public.matmove_trip_contact_cards_safe($1::uuid[]) as result',
      [[openBooking]]
    );
    assert.equal(ownOpenForRider.rows[0].result[0].rider.full_name, 'Rider B');
    assert.equal(ownOpenForRider.rows[0].result[0].payment.status, 'fee_reserved');

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [driverA]);
    const switchedIdentity = await db.query('select auth.uid() as uid');
    assert.equal(switchedIdentity.rows[0].uid, driverA);
    const legacyPrivilege = await db.query(
      `select has_function_privilege('authenticated','public.matmove_trip_contact_cards(uuid[])','EXECUTE') as allowed`
    );
    assert.equal(legacyPrivilege.rows[0].allowed, true);
    const legacyOpenForDriver = await db.query(
      'select public.matmove_trip_contact_cards($1::uuid[]) as result',
      [[openBooking]]
    );
    assert.equal(legacyOpenForDriver.rows[0].result[0].rider, null);
    assert.equal(legacyOpenForDriver.rows[0].result[0].driver, null);
    assert.equal(legacyOpenForDriver.rows[0].result[0].payment, null);
    const anonymousLegacyPrivilege = await db.query(
      `select has_function_privilege('anon','public.matmove_trip_contact_cards(uuid[])','EXECUTE') as allowed`
    );
    assert.equal(anonymousLegacyPrivilege.rows[0].allowed, false);
    const anonymousPrivilege = await db.query(
      `select has_function_privilege('anon','public.matmove_trip_contact_cards_safe(uuid[])','EXECUTE') as allowed`
    );
    assert.equal(anonymousPrivilege.rows[0].allowed, false);
  } finally {
    await db.close();
  }
});
