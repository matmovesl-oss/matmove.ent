import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL(path, import.meta.url), 'utf8');

test('emergency incident schema is private by default and supports only the required read policies', async () => {
  const sql = await read('../supabase/migrations/20261214110000_matmove_safety_emergency_v1.sql');
  for (const table of [
    'matmove_emergency_incidents',
    'matmove_emergency_messages',
    'matmove_emergency_events',
  ]) {
    assert.match(sql, new RegExp('create table if not exists public\\.' + table));
    assert.match(sql, new RegExp('alter table public\\.' + table + ' enable row level security'));
  }
  assert.match(sql, /revoke all on public\.matmove_emergency_incidents,public\.matmove_emergency_messages,public\.matmove_emergency_events from public,anon,authenticated/);
  assert.match(sql, /grant select on public\.matmove_emergency_incidents,public\.matmove_emergency_messages to authenticated/);
  assert.doesNotMatch(sql, /grant select on public\.matmove_public_contacts/,
    'support phone must be exposed through a narrow RPC rather than table access');
  assert.match(sql, /customer_id=\(select auth\.uid\(\)\) or public\.matmove_admin_can\('support'\)/);
  assert.match(sql, /i\.customer_id=\(select auth\.uid\(\)\) or public\.matmove_admin_can\('support'\)/);
  assert.match(sql, /public\.matmove_emergency_customer_actor\(\)/);
  assert.match(sql, /actor uuid:=auth\.uid\(\)/);
  assert.match(sql, /not exists\(select 1 from public\.matmove_staff_access a where a\.id=actor and a\.is_active and a\.removed_at is null\)/);
  assert.match(sql, /public\.matmove_admin_can\('support'\)/);
});

test('SECURITY DEFINER helpers are schema-qualified, use an empty search path and have explicit grants', async () => {
  const sql = await read('../supabase/migrations/20261214110000_matmove_safety_emergency_v1.sql');
  const definers = [...sql.matchAll(/create or replace function[\s\S]*?\$function\$;/gi)]
    .map(match => match[0])
    .filter(block => /security definer/i.test(block));
  const paths = [...sql.matchAll(/set search_path=''/g)];
  assert.equal(definers.length, 13, 'All emergency RPC/helper functions should be Security Definer');
  assert.equal(paths.length, definers.length, 'Every Security Definer function must pin an empty search_path');
  for (const block of definers) {
    assert.match(block, /set search_path=''/);
    const name = block.match(/create or replace function public\.([a-z0-9_]+)/i)?.[1];
    assert.ok(name, 'Every SECURITY DEFINER function must have a public schema name');
    const revokeStart = `revoke all on function public.${name}(`;
    const revokeIndex = sql.indexOf(revokeStart);
    const revokeEnd = sql.indexOf(String.fromCharCode(10), revokeIndex);
    const revokeLine = revokeIndex >= 0 ? sql.slice(revokeIndex, revokeEnd < 0 ? undefined : revokeEnd) : '';
    assert.ok(revokeLine?.endsWith(' from public,anon,authenticated;'),
      name + ' must not be directly executable by PUBLIC, anon or authenticated');
  }
  assert.match(sql, /revoke all on function public\.matmove_emergency_customer_open\(uuid,text,text,text,uuid,double precision,double precision\) from public,anon,authenticated/);
  assert.match(sql, /grant execute on function public\.matmove_emergency_customer_open\(uuid,text,text,text,uuid,double precision,double precision\) to authenticated/);
  assert.doesNotMatch(sql, /grant execute on function public\.matmove_emergency_customer_open\(uuid,text,text,uuid,double precision,double precision\)/);
  for (const name of [
    'matmove_emergency_public_support_contact',
    'matmove_emergency_customer_list',
    'matmove_emergency_customer_messages',
    'matmove_emergency_customer_message',
    'matmove_emergency_admin_list',
    'matmove_emergency_admin_messages',
    'matmove_emergency_admin_events',
    'matmove_emergency_admin_update',
    'matmove_emergency_admin_reply',
  ]) {
    assert.match(sql, new RegExp('grant execute on function public\\.' + name + '\\('));
  }
});

test('customer incident reporting binds the signed-in customer, role, booking and optional GPS', async () => {
  const page = await read('../src/components/SafetyEmergency.tsx');
  const app = await read('../src/App.tsx');
  assert.match(page, /matmove_emergency_customer_list/);
  assert.match(page, /matmove_emergency_customer_messages/);
  assert.match(page, /matmove_emergency_customer_open/);
  assert.match(page, /matmove_emergency_customer_message/);
  assert.match(page, /p_customer_role:role/);
  assert.match(page, /p_booking_id:activeBooking\?\.id/);
  assert.match(page, /p_latitude:location\?\.latitude\?\?null/);
  assert.match(page, /p_longitude:location\?\.longitude\?\?null/);
  assert.match(page, /navigator\.geolocation/);
  assert.match(page, /MatMove support is not a police, ambulance or emergency-response service/i);
  assert.match(page, /data\?\.user_id!==actor/);
  assert.match(app, /SafetyEmergency userId=\{profile\.id\} role=\{profile\.role\}/);
});

test('safety contact uses the Admin-managed public WhatsApp contact and never hardcodes a phone number', async () => {
  const page = await read('../src/components/SafetyEmergency.tsx');
  assert.match(page, /matmove_emergency_public_support_contact/);
  assert.match(page, /data\?\.whatsapp_phone/);
  assert.doesNotMatch(page, /from\(['\"]matmove_public_contacts['\"]\)/);
  assert.match(page, /tel:\+'/);
  assert.match(page, /https:\/\/wa\.me\//);
  assert.doesNotMatch(page, /tel:\+232|\+232\s*903\s*30362/);
});
