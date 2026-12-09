import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('KYC draft SQL strips all legacy National ID aliases at save time and scrubs old draft rows', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261209135000_matmove_kyc_draft_private_id_sanitization_v1.sql', import.meta.url), 'utf8');
  assert.match(sql, /create or replace function public\.matmove_save_kyc_draft\(/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /perform public\.matmove_customer_me\(\)/);
  assert.match(sql, /where r\.profile_id = auth\.uid\(\) and r\.role::text = v_role/);
  assert.match(sql, /jsonb_set\(\s*v_payload\s*,\s*'\{ob_identity\}'/);
  for (const key of ['idNumber', 'nationalId', 'national_id', 'nin']) {
    assert.match(sql, new RegExp(key));
  }
  assert.match(sql, /update public\.matmove_kyc_drafts/i);
  assert.match(sql, /payload->'ob_identity'\) \?\| array/i);
  assert.match(sql, /set payload = jsonb_set\([\s\S]*?'\{ob_identity\}'[\s\S]*?where jsonb_typeof\(payload->'ob_identity'\) = 'object'/i);
  assert.match(sql, /set payload = excluded\.payload/);
  assert.doesNotMatch(sql, /update public\.(?:kyc_submissions|kyc_documents|profiles)/i);
});

test('KYC draft SQL leaves version, step and timestamps unchanged during legacy row cleanup', async () => {
  const sql = await readFile(new URL('../supabase/migrations/20261209135000_matmove_kyc_draft_private_id_sanitization_v1.sql', import.meta.url), 'utf8');
  const cleanup = sql.slice(sql.toLowerCase().indexOf('update public.matmove_kyc_drafts'));
  assert.doesNotMatch(cleanup, /set\s+(?:version|step|updated_at)\s*=/i);
  assert.match(cleanup, /where jsonb_typeof\(payload->'ob_identity'\) = 'object'/i);
});
