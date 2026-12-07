import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('support safety category is accepted with per-customer request-key isolation', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      create table public.matmove_support_conversations (
        id uuid primary key default gen_random_uuid(),
        ticket_number bigserial unique not null,
        customer_id uuid not null,
        request_key uuid not null,
        subject text not null,
        category text not null default 'other',
        status text not null default 'open',
        created_at timestamptz not null default now(),
        last_message_at timestamptz not null default now(),
        unique(customer_id,request_key)
      );
      create table public.matmove_support_messages (
        id bigserial primary key,
        conversation_id uuid not null references public.matmove_support_conversations(id),
        sender_id uuid not null,
        sender_type text not null,
        request_key uuid not null,
        body text not null,
        created_at timestamptz not null default now()
      );
      create function public.matmove_support_customer_actor()
      returns uuid language plpgsql stable security definer as $$
      begin
        if auth.uid() is null then raise exception 'AUTH: Sign in to contact support.'; end if;
        return auth.uid();
      end;
      $$;
    `);

    const migration = await readFile(new URL('../supabase/migrations/20261207152000_matmove_support_safety_category_v1.sql', import.meta.url), 'utf8');
    await db.exec(migration);

    const customerA = '50000000-0000-4000-8000-000000000001';
    const customerB = '50000000-0000-4000-8000-000000000002';
    const requestKey = '60000000-0000-4000-8000-000000000001';

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [customerA]);
    const opened = await db.query(
      'select public.matmove_support_customer_open($1,$2,$3,$4) as result',
      [requestKey,'Urgent safety report','safety','I need help with a safety concern.']
    );
    assert.equal(opened.rows[0].result.conversation.category, 'safety');
    assert.equal(opened.rows[0].result.message.sender_type, 'customer');
    const firstConversationId = opened.rows[0].result.conversation.id;
    const firstMessageId = opened.rows[0].result.message.id;

    const retry = await db.query(
      'select public.matmove_support_customer_open($1,$2,$3,$4) as result',
      [requestKey,'Urgent safety report','safety','I need help with a safety concern.']
    );
    assert.equal(retry.rows[0].result.conversation.id, firstConversationId);
    assert.equal(retry.rows[0].result.message.id, firstMessageId);

    await assert.rejects(
      db.query(
        'select public.matmove_support_customer_open($1,$2,$3,$4)',
        [requestKey,'Urgent safety report','safety','A different body']
      ),
      /CONFLICT/
    );

    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [customerB]);
    const otherCustomer = await db.query(
      'select public.matmove_support_customer_open($1,$2,$3,$4) as result',
      [requestKey,'Urgent safety report','safety','I need help with a safety concern.']
    );
    assert.notEqual(otherCustomer.rows[0].result.conversation.id, firstConversationId);

    const rows = await db.query(
      'select customer_id,count(*)::int as count from public.matmove_support_conversations group by customer_id order by customer_id'
    );
    assert.equal(rows.rows.length, 2);
    assert.deepEqual(rows.rows.map(row => row.count), [1,1]);
  } finally {
    await db.close();
  }
});
