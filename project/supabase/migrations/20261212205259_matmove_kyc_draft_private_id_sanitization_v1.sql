-- Remove legacy raw National ID values from the customer-side KYC draft only.
-- Verified identity data remains in the existing private verified-identity workflow.
-- This migration never changes KYC submissions, documents, review receipts or profile rows.

create or replace function public.matmove_save_kyc_draft(
  p_expected bigint,
  p_step text,
  p_payload jsonb,
  p_role text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  d public.matmove_kyc_drafts%rowtype;
  k text;
  item jsonb;
  v_payload jsonb;
  v_path text;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_status text;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;
  perform public.matmove_customer_me();

  if v_role not in ('rider','driver','merchant')
     or not exists (
       select 1 from public.user_roles r
       where r.profile_id = auth.uid() and r.role::text = v_role
     ) then
    raise exception 'FORBIDDEN: This Customer role has not been added to your account.';
  end if;

  select * into p from public.profiles where id = auth.uid() for update;
  select s.status::text into v_status
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc limit 1;

  if v_status in ('approved','submitted','under_review')
     or (v_status is null and p.role = v_role and p.kyc_status::text = 'approved') then
    raise exception 'LOCKED: This role verification is already submitted or approved.';
  end if;

  if p_expected is null or p_expected < 0
     or p_step is null
     or p_step not in ('personal','identity','documents','selfie','vehicle','review') then
    raise exception 'INVALID: Invalid draft version or verification step.';
  end if;

  if jsonb_typeof(p_payload) is distinct from 'object'
     or octet_length(p_payload::text) > 65536 then
    raise exception 'INVALID: Verification draft is too large or invalid.';
  end if;

  for k in select jsonb_object_keys(p_payload) loop
    if k not in ('ob_role','ob_personal','ob_identity','ob_docs','ob_selfie','ob_vehicle','ob_driver','ob_merchant') then
      raise exception 'INVALID: Unsupported verification draft field.';
    end if;
  end loop;

  if p_payload ? 'ob_role' and p_payload->>'ob_role' is distinct from v_role then
    raise exception 'FORBIDDEN: The draft cannot change its Customer role.';
  end if;

  foreach k in array array['ob_personal','ob_identity','ob_docs','ob_vehicle','ob_driver','ob_merchant'] loop
    if p_payload ? k and jsonb_typeof(p_payload->k) is distinct from 'object' then
      raise exception 'INVALID: Invalid verification draft section.';
    end if;
  end loop;

  if p_payload ? 'ob_selfie'
     and jsonb_typeof(p_payload->'ob_selfie') not in ('object','null') then
    raise exception 'INVALID: Invalid selfie draft.';
  end if;

  for item in
    select value from jsonb_each(coalesce(p_payload->'ob_docs','{}'::jsonb))
    union all
    select p_payload->'ob_selfie' where jsonb_typeof(p_payload->'ob_selfie') = 'object'
  loop
    v_path := nullif(item->>'id','');
    if v_path is not null
       and (left(v_path, length(p.id::text)+1) <> p.id::text||'/' or v_path like '%/../%') then
      raise exception 'FORBIDDEN: Draft uploads must belong to your own account.';
    end if;
  end loop;

  select * into d
  from public.matmove_kyc_drafts
  where user_id = p.id and target_role::text = v_role
  for update;

  if coalesce(d.version, 0) <> p_expected then
    raise exception 'CONFLICT: This draft changed in another session. Reload the saved draft before continuing.';
  end if;

  -- Always discard legacy raw National ID aliases at the database boundary,
  -- including values sent by older clients that do not yet sanitize locally.
  v_payload := p_payload || jsonb_build_object('ob_role', v_role);
  if jsonb_typeof(v_payload->'ob_identity') = 'object' then
    v_payload := jsonb_set(
      v_payload,
      '{ob_identity}',
      (v_payload->'ob_identity') - array['idNumber','nationalId','national_id','nin'],
      true
    );
  end if;

  insert into public.matmove_kyc_drafts(user_id, target_role, payload, step, version, updated_at)
  values (p.id, v_role::public.user_role, v_payload, p_step, p_expected + 1, now())
  on conflict (user_id, target_role) do update
    set payload = excluded.payload,
        step = excluded.step,
        version = excluded.version,
        updated_at = excluded.updated_at
  returning * into d;

  return jsonb_build_object('version', d.version, 'savedAt', d.updated_at);
end;
$function$;

-- Clean only the four legacy identity keys from existing draft JSON.
-- Preserve row ownership, version, step, updated_at and every other draft field.
update public.matmove_kyc_drafts
set payload = jsonb_set(
  payload,
  '{ob_identity}',
  (payload->'ob_identity') - array['idNumber','nationalId','national_id','nin'],
  true
)
where jsonb_typeof(payload->'ob_identity') = 'object'
  and (payload->'ob_identity') ?| array['idNumber','nationalId','national_id','nin'];
