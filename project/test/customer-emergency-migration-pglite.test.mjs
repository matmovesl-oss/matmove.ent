import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migrationPath = '../supabase/migrations/20261214123059_matmove_safety_emergency_v1.sql';

test('emergency migration executes in an isolated PostgreSQL engine and enforces incident ownership and Support permissions', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (
        id uuid primary key,
        email text,
        phone text
      );
      create function auth.uid() returns uuid
      language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;

      create table public.profiles (
        id uuid primary key,
        role text not null,
        full_name text,
        first_name text,
        last_name text,
        phone text,
        phone_number text
      );
      create table public.user_roles (
        profile_id uuid not null,
        role text not null
      );
      create table public.matmove_staff_access (
        id uuid primary key,
        is_active boolean not null,
        is_owner boolean not null default false,
        removed_at timestamptz,
        permissions jsonb not null default '{}'::jsonb
      );
      create table public.bookings (
        id uuid primary key,
        rider_id uuid,
        driver_id uuid,
        status text,
        pickup_location text,
        destination_location text
      );

      create table public.matmove_public_contacts (
        id uuid primary key,
        kind text not null,
        whatsapp_phone text,
        is_active boolean not null default false,
        display_order integer not null default 0
      );
      insert into public.matmove_public_contacts(id,kind,whatsapp_phone,is_active,display_order) values
        ('80000000-0000-4000-8000-000000000001','whatsapp','+232 76 123 456',true,5),
        ('80000000-0000-4000-8000-000000000002','whatsapp','+232 77 000 000',false,0),
        ('80000000-0000-4000-8000-000000000003','phone','+232 78 000 000',true,0);
      create function public.matmove_admin_can(p_key text)
      returns boolean language sql stable security definer set search_path=''
      as $$
        select exists(
          select 1 from public.matmove_staff_access a
          where a.id=auth.uid()
            and a.is_active
            and a.removed_at is null
            and (a.is_owner or coalesce(a.permissions,'{}'::jsonb) ? p_key)
        )
      $$;
      grant usage on schema public,auth to anon,authenticated;
      grant execute on function auth.uid() to anon,authenticated;
    `);

    const migration = await readFile(new URL(migrationPath, import.meta.url), 'utf8');
    await db.exec(migration);

    const customerA = '50000000-0000-4000-8000-000000000001';
    const customerB = '50000000-0000-4000-8000-000000000002';
    const supportA = '50000000-0000-4000-8000-000000000003';
    const supportB = '50000000-0000-4000-8000-000000000004';
    const noSupport = '50000000-0000-4000-8000-000000000005';
    const staffCustomer = '50000000-0000-4000-8000-000000000006';
    const bookingA = '60000000-0000-4000-8000-000000000001';
    const requestA = '70000000-0000-4000-8000-000000000001';
    const requestB = '70000000-0000-4000-8000-000000000002';
    const replyKey = '70000000-0000-4000-8000-000000000003';

    await db.query(
      'insert into auth.users(id,email,phone) values ($1,$2,$3),($4,$5,$6),($7,$8,$9),($10,$11,$12),($13,$14,$15)',
      [
        customerA,'rider@example.com','+23270000001',
        customerB,'merchant@example.com','+23270000002',
        supportA,'support-a@matmove.test','+23270000003',
        supportB,'support-b@matmove.test','+23270000004',
        noSupport,'other-admin@matmove.test','+23270000005',
      ]
    );
    await db.query(
      'insert into public.profiles(id,role,full_name,phone) values ($1,$2,$3,$4),($5,$6,$7,$8),($9,$10,$11,$12),($13,$14,$15,$16),($17,$18,$19,$20)',
      [
        customerA,'rider','Rider One','+23270000001',
        customerB,'merchant','Merchant Two','+23270000002',
        supportA,'admin','Support One',null,
        supportB,'admin','Support Two',null,
        noSupport,'admin','Dashboard Admin',null,
      ]
    );
    await db.query(
      'insert into public.user_roles(profile_id,role) values ($1,$2),($3,$4)',
      [customerA,'rider',customerB,'merchant']
    );
    await db.query(
      'insert into public.matmove_staff_access(id,is_active,is_owner,permissions) values ($1,true,false,$2),($3,true,false,$4),($5,true,false,$6)',
      [supportA,JSON.stringify({support:true}),supportB,JSON.stringify({support:true}),noSupport,JSON.stringify({dashboard:true})]
    );
    await db.query(
      'insert into public.bookings(id,rider_id,status,pickup_location,destination_location) values ($1,$2,$3,$4,$5)',
      [bookingA,customerA,'pending','Freetown','Lumley']
    );

    const as = async (id, role='authenticated') => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
      await db.exec('set role ' + role);
    };
    const rpc = async (name,args=[]) => {
      const placeholders=args.map((_,i)=>'$'+(i+1)).join(',');
      const result=await db.query(`select public.${name}(${placeholders}) as data`,args);
      return result.rows[0].data;
    };

    await as(customerA);
    const publicContact=await rpc('matmove_emergency_public_support_contact');
    assert.deepEqual(publicContact,{whatsapp_phone:'23276123456'},
      'customer receives only the active WhatsApp number, not direct table access');
    await assert.rejects(
      db.query('select whatsapp_phone from public.matmove_public_contacts'),
      /permission denied/,
      'authenticated customers must not receive table-level access to the contacts table'
    );

    const opened=await rpc('matmove_emergency_customer_open',[
      requestA,'rider','personal_safety','I need help near my pickup.',bookingA,8.4840,-13.2299
    ]);
    assert.equal(opened.user_id,customerA);
    assert.equal(opened.incident.category,'personal_safety');
    assert.equal(opened.incident.priority,'critical');
    assert.equal(typeof opened.incident.incident_number,'string');
    const incidentId=opened.incident.id;
    const firstMessageId=opened.message_id;

    const retry=await rpc('matmove_emergency_customer_open',[
      requestA,'rider','personal_safety','I need help near my pickup.',bookingA,8.4840,-13.2299
    ]);
    assert.equal(retry.incident.id,incidentId,'same request key must return the original incident');
    assert.equal(retry.message_id,firstMessageId,'same request key must not create a duplicate first message');
    await assert.rejects(
      rpc('matmove_emergency_customer_open',[
        requestA,'rider','personal_safety','A different description.',bookingA,8.4840,-13.2299
      ]),
      /CONFLICT/
    );
    await assert.rejects(
      rpc('matmove_emergency_customer_open',[
        requestB,'driver','accident','Spoofed role.',bookingA,null,null
      ]),
      /role is not linked/
    );

    const ownList=await rpc('matmove_emergency_customer_list');
    assert.equal(ownList.items.length,1);
    assert.equal(ownList.items[0].id,incidentId);
    assert.equal(ownList.items[0].booking_id,bookingA);
    assert.equal(ownList.items[0].last_message,'I need help near my pickup.');
    const ownMessages=await rpc('matmove_emergency_customer_messages',[incidentId]);
    assert.equal(ownMessages.messages.length,1);
    assert.equal(ownMessages.messages[0].id,firstMessageId);

    await as(customerB);
    await assert.rejects(
      rpc('matmove_emergency_customer_open',[
        requestB,'merchant','other','Attempt to attach another customer\'s ride.',bookingA,null,null
      ]),
      /not linked to this account/
    );
    const otherList=await rpc('matmove_emergency_customer_list');
    assert.equal(otherList.items.length,0);
    const hiddenIncidents=await db.query('select id from public.matmove_emergency_incidents');
    const hiddenMessages=await db.query('select id from public.matmove_emergency_messages where incident_id=$1',[incidentId]);
    assert.equal(hiddenIncidents.rows.length,0,'RLS must hide another customer\'s incident');
    assert.equal(hiddenMessages.rows.length,0,'RLS must hide another customer\'s messages');
    await assert.rejects(rpc('matmove_emergency_customer_messages',[incidentId]),/unavailable/);
    await assert.rejects(
      db.query("insert into public.matmove_emergency_incidents(customer_id,customer_role,request_key,category,description) values ($1,'merchant',$2,'other','forged')",[customerB,requestB]),
      /permission denied/
    );

    await as(noSupport);
    await assert.rejects(rpc('matmove_emergency_admin_list',['all']),/Support assignment required/);

    await as(supportA);
    const adminList=await rpc('matmove_emergency_admin_list',['all']);
    assert.equal(adminList.actor_id,supportA);
    assert.equal(adminList.items.length,1);
    assert.equal(adminList.items[0].customer_id,customerA);
    assert.equal(adminList.items[0].customer_email,'rider@example.com');
    assert.equal(adminList.items[0].pickup_location,'Freetown');
    const adminMessages=await rpc('matmove_emergency_admin_messages',[incidentId]);
    assert.equal(adminMessages.actor_id,supportA);
    assert.equal(adminMessages.messages.length,1);
    const assigned=await rpc('matmove_emergency_admin_update',[incidentId,'acknowledged',supportB]);
    assert.equal(assigned.status,'acknowledged');
    assert.equal(assigned.assigned_to,supportB);

    const reply=await rpc('matmove_emergency_admin_reply',[
      incidentId,replyKey,'MatMove Support has received your report.','in_progress'
    ]);
    assert.equal(reply.status,'in_progress');
    const replyRetry=await rpc('matmove_emergency_admin_reply',[
      incidentId,replyKey,'MatMove Support has received your report.','in_progress'
    ]);
    assert.equal(replyRetry.id,reply.id,'admin reply retry must reuse the existing message');
    const events=await rpc('matmove_emergency_admin_events',[incidentId]);
    assert.ok(events.items.some(event=>event.event_type==='incident_reported'));
    assert.ok(events.items.some(event=>event.event_type==='admin_reply'));
    assert.ok(events.items.some(event=>event.event_type==='status_changed'));

    await db.exec('reset role');
    await db.query(
      'insert into auth.users(id,email) values ($1,$2)',
      [staffCustomer,'staff-rider@matmove.test']
    );
    await db.query(
      'insert into public.profiles(id,role,full_name) values ($1,$2,$3)',
      [staffCustomer,'rider','Staff Customer']
    );
    await db.query(
      'insert into public.matmove_staff_access(id,is_active,is_owner,permissions) values ($1,true,false,$2)',
      [staffCustomer,JSON.stringify({support:false})]
    );
    await as(staffCustomer);
    await assert.rejects(rpc('matmove_emergency_customer_list'),/valid MatMove customer account/);

    await as(supportA);
    await rpc('matmove_emergency_admin_update',[incidentId,'resolved',supportB]);
    await as(customerA);
    const customerReplyKey='70000000-0000-4000-8000-000000000004';
    const customerReply=await rpc('matmove_emergency_customer_message',[
      incidentId,customerReplyKey,'I am now safe.'
    ]);
    assert.equal(customerReply.incident_id,incidentId);
    const reopened=await rpc('matmove_emergency_customer_list');
    assert.equal(reopened.items[0].status,'new','customer reply should reopen a resolved incident');

    await as('50000000-0000-4000-8000-000000000099','anon');
    await assert.rejects(db.query('select id from public.matmove_emergency_incidents'),/permission denied/);
    await assert.rejects(rpc('matmove_emergency_public_support_contact'),/permission denied/);
  } finally {
    await db.close();
  }
});
