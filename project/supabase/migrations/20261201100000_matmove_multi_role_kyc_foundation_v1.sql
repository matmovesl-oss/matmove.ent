
-- Preserve strict new-phone validation while safely normalizing legacy data.
create or replace function public.matmove_customer_phone_match(p_phone text)
returns text
language plpgsql
immutable
set search_path = pg_catalog, public
as $phone$
declare
  v text := regexp_replace(trim(coalesce(p_phone,'')), '[[:space:]().-]', '', 'g');
begin
  if v = '' then return null; end if;
  if length(v) = 9 and left(v,1) = '0' and substring(v from 2) ~ '^[0-9]{8}' then
    v := '+232' || substring(v from 2);
  elsif length(v) = 8 and v ~ '^[0-9]{8}' then
    v := '+232' || v;
  elsif length(v) = 11 and left(v,3) = '232' and substring(v from 4) ~ '^[0-9]{8}' then
    v := '+' || v;
  end if;
  if left(v,4) = '+232' and length(v) <> 12 then return null; end if;
  if left(v,1) = '+' and length(v) between 9 and 16
     and substring(v from 2) ~ '^[1-9][0-9]+' then
    return v;
  end if;
  return null;
end;
$phone$;

revoke all on function public.matmove_customer_phone_match(text) from public, anon, authenticated;

-- MatMove multi-role identity and independent role KYC foundation.
-- profiles.role remains the active dashboard mode for compatibility with
-- existing ride, dispatch, merchant and wallet authorization rules.
begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.matmove_verified_identities (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  source_submission_id uuid not null references public.kyc_submissions(id) on delete restrict,
  national_id_ciphertext bytea not null,
  national_id_fingerprint bytea not null unique,
  national_id_last_four text not null,
  verified_by uuid not null references auth.users(id) on delete restrict,
  verified_at timestamptz not null default now()
);
revoke all on private.matmove_verified_identities from public, anon, authenticated, service_role;

-- Generate the encryption/HMAC key once in Supabase Vault. It is never returned by an RPC.
do $identity_key$
begin
  if to_regclass('vault.secrets') is not null
     and not exists (select 1 from vault.secrets where name = 'matmove_kyc_nin_encryption_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'matmove_kyc_nin_encryption_key',
      'Encryption and keyed fingerprint key for MatMove Admin-verified National ID values'
    );
  end if;
end;
$identity_key$;

alter table public.profiles
  add column if not exists kyc_rejection_reason text,
  add column if not exists kyc_reviewed_at timestamptz,
  add column if not exists kyc_reviewed_by uuid,
  add column if not exists kyc_review_version bigint not null default 0;

alter table public.kyc_submissions
  add column if not exists details jsonb not null default '{}'::jsonb,
  add column if not exists review_version bigint not null default 0;

create table if not exists public.matmove_kyc_drafts (
  user_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  step text not null default 'personal',
  version bigint not null default 1,
  updated_at timestamptz not null default now(),
  constraint matmove_kyc_drafts_pkey primary key (user_id)
);

create table if not exists public.matmove_kyc_review_events (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id),
  submission_id uuid not null references public.kyc_submissions(id),
  reviewer_id uuid not null references auth.users(id),
  decision text not null check (decision in ('approved','rejected','resubmission_required')),
  reason text,
  review_version bigint not null,
  created_at timestamptz not null default now()
);

alter table public.matmove_kyc_drafts
  add column if not exists target_role public.user_role;

update public.matmove_kyc_drafts d
set target_role = (
  case
    when d.payload->>'ob_role' in ('rider','driver','merchant') then d.payload->>'ob_role'
    when p.role in ('rider','driver','merchant') then p.role
    when p.customer_onboarding_role in ('rider','driver','merchant') then p.customer_onboarding_role
    else 'rider'
  end
)::public.user_role
from public.profiles p
where p.id = d.user_id
  and d.target_role is null;

update public.matmove_kyc_drafts
set target_role = 'rider'::public.user_role
where target_role is null;

alter table public.matmove_kyc_drafts
  alter column target_role set not null;

alter table public.matmove_kyc_drafts
  drop constraint if exists matmove_kyc_drafts_pkey;

alter table public.matmove_kyc_drafts
  add constraint matmove_kyc_drafts_pkey primary key (user_id, target_role);

-- Safe compatibility backfill: only profiles with a valid customer active role
-- and no role memberships at all are backfilled. Conflicting/mixed role records
-- are intentionally left untouched for manual review.
insert into public.user_roles(profile_id, role)
select p.id, p.role::public.user_role
from public.profiles p
where p.role in ('rider','driver','merchant')
  and not exists (
    select 1 from public.user_roles ur where ur.profile_id = p.id
  )
on conflict (profile_id, role) do nothing;

create or replace function public.matmove_customer_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_roles jsonb := '[]'::jsonb;
  v_role_statuses jsonb := '{}'::jsonb;
  v_active_status text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot use the Customer Portal.';
    end if;
  end if;

  select * into p from public.profiles where id = auth.uid();
  if not found then
    return null;
  end if;

  if p.role is not null and p.role not in ('rider','driver','merchant') then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  if exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text not in ('rider','driver','merchant')
  ) then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  select coalesce(
    jsonb_agg(r.role::text order by (r.role::text = p.role::text) desc, r.role::text),
    '[]'::jsonb
  )
  into v_roles
  from public.user_roles r
  where r.profile_id = p.id
    and r.role::text in ('rider','driver','merchant');

  if jsonb_array_length(v_roles) = 0 and p.role in ('rider','driver','merchant') then
    v_roles := jsonb_build_array(p.role::text);
  end if;

  if p.role is null or not (v_roles ? p.role::text) then
    raise exception 'CONFLICT: Your active Customer role needs support review.';
  end if;

  select coalesce(jsonb_object_agg(x.role, x.status), '{}'::jsonb)
  into v_role_statuses
  from (
    select
      r.role::text as role,
      coalesce(
        (
          select s.status::text
          from public.kyc_submissions s
          where s.profile_id = p.id
            and s.target_role::text = r.role::text
          order by s.created_at desc, s.id desc
          limit 1
        ),
        case
          when r.role::text = p.role::text then coalesce(p.kyc_status::text, 'not_started')
          else 'not_started'
        end
      ) as status
    from public.user_roles r
    where r.profile_id = p.id
      and r.role::text in ('rider','driver','merchant')
  ) x;

  if not (v_role_statuses ? p.role::text) then
    v_role_statuses := v_role_statuses || jsonb_build_object(
      p.role::text, coalesce(p.kyc_status::text, 'not_started')
    );
  end if;

  v_active_status := coalesce(v_role_statuses->>p.role::text, p.kyc_status::text, 'not_started');

  return jsonb_build_object(
    'user', jsonb_build_object(
      'id', p.id,
      'email', p.email,
      'phone', coalesce(p.phone, ''),
      'firstName', coalesce(p.first_name, ''),
      'lastName', coalesce(p.last_name, '')
    ),
    'roles', v_roles,
    'activeRole', p.role::text,
    'roleStatuses', v_role_statuses,
    'kycStatus', v_active_status
  );
end;
$function$;

create or replace function public.matmove_save_customer_account(p_role text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  u auth.users%rowtype;
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_phone text;
  v_active_role text;
  v_role_count integer := 0;
  v_existing_phone text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in before completing your account.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot create a Customer account.';
    end if;
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose rider, driver or merchant.';
  end if;

  select * into u from auth.users where id = auth.uid() for update;
  if not found or nullif(u.email, '') is null then
    raise exception 'FORBIDDEN: An authenticated email account is required.';
  end if;

  v_phone := public.matmove_customer_phone(p_phone);
  if v_phone is null then
    raise exception 'INVALID: Enter a valid phone number, for example +232 76 000 000.';
  end if;

  if exists (
    select 1 from public.profiles other
    where other.id <> u.id
      and public.matmove_customer_phone_match(coalesce(nullif(other.phone,''), other.phone_number)) = v_phone
  ) then
    raise exception 'CONFLICT: This phone number is already registered. Sign in to that account or use another number.';
  end if;

  select * into p from public.profiles where id = u.id for update;

  if not found then
    v_active_role := v_role;
    insert into public.profiles(
      id, email, phone, phone_number, role, kyc_status,
      customer_onboarding_role, customer_account_started_at, updated_at
    )
    values (
      u.id, u.email, v_phone, v_phone, v_active_role, 'not_started',
      v_active_role, now(), now()
    );
  else
    if p.role is not null and p.role not in ('rider','driver','merchant') then
      raise exception 'FORBIDDEN: Administrative accounts cannot be converted here.';
    end if;

    if exists (
      select 1 from public.user_roles
      where profile_id = u.id and role::text not in ('rider','driver','merchant')
    ) then
      raise exception 'FORBIDDEN: Administrative roles cannot be changed here.';
    end if;

    select count(*) into v_role_count
    from public.user_roles where profile_id = u.id;

    if nullif(trim(coalesce(p.phone,'')), '') is not null
       or nullif(trim(coalesce(p.phone_number,'')), '') is not null then
      v_existing_phone := public.matmove_customer_phone(coalesce(nullif(p.phone,''), p.phone_number));
      if v_existing_phone is distinct from v_phone then
        raise exception 'LOCKED: Your MatMove phone number is already linked. Contact support to change it.';
      end if;
    end if;

    if p.role in ('rider','driver','merchant') then
      v_active_role := p.role;
    elsif v_role_count = 1 then
      select role::text into v_active_role
      from public.user_roles where profile_id = u.id limit 1;
    elsif v_role_count = 0 then
      v_active_role := v_role;
    else
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    if v_active_role not in ('rider','driver','merchant') then
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    update public.profiles
    set email = coalesce(nullif(email,''), u.email),
        phone = coalesce(nullif(phone,''), v_phone),
        phone_number = coalesce(nullif(phone_number,''), v_phone),
        role = v_active_role,
        customer_onboarding_role = coalesce(customer_onboarding_role, v_active_role),
        customer_account_started_at = coalesce(customer_account_started_at, now()),
        updated_at = now()
    where id = u.id;
  end if;

  -- The active role is always retained. A newly requested role is added; it
  -- never replaces another customer role or changes the active dashboard.
  insert into public.user_roles(profile_id, role)
  values (u.id, v_active_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  insert into public.user_roles(profile_id, role)
  values (u.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  perform public.ensure_matmove_wallets(u.id);

  return public.matmove_customer_me();
end;
$function$;

create or replace function public.matmove_customer_kyc_draft(p_role text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  d public.matmove_kyc_drafts%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_status text;
  v_reason text;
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

  select * into p from public.profiles where id = auth.uid();
  select s.status::text, s.rejection_reason
    into v_status, v_reason
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_status is null and p.role = v_role then
    v_status := coalesce(p.kyc_status::text, 'not_started');
    v_reason := p.kyc_rejection_reason;
  end if;

  select * into d
  from public.matmove_kyc_drafts
  where user_id = p.id and target_role::text = v_role;

  return jsonb_build_object(
    'locked', v_status in ('approved','submitted','under_review'),
    'status', coalesce(v_status, 'not_started'),
    'reason', v_reason,
    'reviewVersion', coalesce(d.version, 0),
    'role', v_role,
    'payload', case when v_status in ('approved','submitted','under_review') then null else coalesce(d.payload, '{}'::jsonb) end,
    'step', coalesce(d.step, 'personal'),
    'version', coalesce(d.version, 0),
    'updatedAt', d.updated_at
  );
end;
$function$;

create or replace function public.matmove_customer_kyc_draft()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_customer_kyc_draft(v_role);
end;
$function$;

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

  v_payload := p_payload || jsonb_build_object('ob_role', v_role);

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

create or replace function public.matmove_save_kyc_draft(p_expected bigint, p_step text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_save_kyc_draft(p_expected, p_step, p_payload, v_role);
end;
$function$;

create or replace function public.matmove_submit_customer_kyc(
  p_role text,
  p_details jsonb,
  p_documents jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user uuid := auth.uid();
  v_role text := lower(trim(coalesce(p_role, '')));
  p public.profiles%rowtype;
  v_submission uuid;
  v_prior_status text;
  d jsonb;
  o record;
  v_types text[] := array[]::text[];
  v_paths text[] := array[]::text[];
  v_path text;
  v_type text;
  v_size bigint;
  v_dob date;
  v_phone text;
  v_first text;
  v_last text;
  v_details jsonb;
begin
  if v_user is null then
    raise exception 'FORBIDDEN: Sign in before submitting KYC.';
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose Rider, Driver or Merchant.';
  end if;

  perform 1 from auth.users where id = v_user for update;
  if jsonb_typeof(p_details) is distinct from 'object'
     or jsonb_typeof(p_documents) is distinct from 'array' then
    raise exception 'INVALID: Personal details and uploaded documents are required.';
  end if;

  v_first := trim(coalesce(p_details->>'firstName',''));
  v_last := trim(coalesce(p_details->>'lastName',''));
  if length(v_first) < 2 or length(v_first) > 100
     or length(v_last) < 2 or length(v_last) > 100 then
    raise exception 'INVALID: Enter your first and last name.';
  end if;

  begin
    v_dob := (p_details->>'dateOfBirth')::date;
  exception when others then
    raise exception 'INVALID: Enter a valid date of birth.';
  end;

  if v_dob is null or v_dob >= current_date or v_dob < date '1900-01-01' then
    raise exception 'INVALID: Enter your actual date of birth.';
  end if;

  if length(trim(coalesce(p_details->>'residentialAddress',''))) < 5 then
    raise exception 'INVALID: Enter your residential address.';
  end if;

  v_phone := public.matmove_customer_phone(p_details->>'phone');
  perform public.matmove_save_customer_account(v_role, v_phone);

  select * into p from public.profiles where id = v_user for update;
  select s.status::text into v_prior_status
  from public.kyc_submissions s
  where s.profile_id = v_user and s.target_role::text = v_role
  order by s.created_at desc, s.id desc limit 1;

  if v_prior_status = 'approved' then
    select id into v_submission
    from public.kyc_submissions
    where profile_id = v_user and target_role::text = v_role and status::text = 'approved'
    order by created_at desc, id desc limit 1;
    return jsonb_build_object(
      'success', true, 'role', v_role, 'kyc_status', 'approved',
      'kyc_submission_id', v_submission, 'already_approved', true
    );
  end if;

  if v_prior_status in ('submitted','under_review') then
    raise exception 'LOCKED: Your % verification is already awaiting Admin review.', v_role;
  end if;

  if jsonb_array_length(p_documents) < 3 or jsonb_array_length(p_documents) > 12 then
    raise exception 'INVALID: Upload both sides of your National ID and a selfie.';
  end if;

  for d in select value from jsonb_array_elements(p_documents) loop
    v_path := d->>'storage_path';
    v_type := d->>'document_type';

    if v_type is null or v_type not in (
      'identity_front','identity_back','drivers_license_front',
      'drivers_license_back','business_document','selfie'
    ) then
      raise exception 'INVALID: Unsupported KYC document type.';
    end if;

    if v_path is null or left(v_path, length(v_user::text)+1) <> v_user::text||'/'
       or v_path like '%/../%' or v_path = any(v_paths) then
      raise exception 'INVALID: Each document must be a distinct upload belonging to your account.';
    end if;

    select metadata into o
    from storage.objects
    where bucket_id = 'kyc-documents' and name = v_path;
    if not found then
      raise exception 'INVALID: An upload could not be verified. Upload it again before submitting.';
    end if;

    if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
      raise exception 'INVALID: Uploaded file size could not be verified.';
    end if;

    v_size := (o.metadata->>'size')::bigint;
    if v_size < 1 or v_size > 10485760
       or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
       or (v_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
      raise exception 'INVALID: Use supported images or PDF files, up to 10 MB; the selfie must be an image.';
    end if;

    v_paths := array_append(v_paths, v_path);
    v_types := array_append(v_types, v_type);
  end loop;

  if not ('identity_front' = any(v_types) and 'identity_back' = any(v_types) and 'selfie' = any(v_types)) then
    raise exception 'INVALID: Every role must submit National ID front, National ID back and a selfie.';
  end if;

  if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
    raise exception 'INVALID: Driver applicants must also upload the driving licence.';
  end if;

  if v_role = 'merchant'
     and coalesce(p_details->>'businessType','') <> 'Digital / Online Only'
     and not ('business_document' = any(v_types)) then
    raise exception 'INVALID: Merchant applicants must also upload their business document.';
  end if;

  v_details := p_details - 'idNumber' - 'nationalId' - 'nin' - 'passcode' - 'password';

  select id into v_submission
  from public.kyc_submissions
  where profile_id = v_user
    and target_role::text = v_role
    and status::text = 'draft'
  order by created_at desc, id desc
  limit 1;

  if v_submission is null then
    insert into public.kyc_submissions(
      profile_id, target_role, status, submitted_at, details, review_version
    )
    values (
      v_user, v_role::public.user_role, 'submitted'::public.kyc_status,
      now(), v_details, 0
    )
    returning id into v_submission;
  else
    update public.kyc_submissions
    set status = 'submitted'::public.kyc_status,
        submitted_at = now(),
        details = v_details,
        rejection_reason = null,
        reviewed_at = null,
        reviewer_id = null
    where id = v_submission;
  end if;

  delete from public.kyc_documents where submission_id = v_submission;

  for d in select value from jsonb_array_elements(p_documents) loop
    select (metadata->>'size')::bigint into v_size
    from storage.objects
    where bucket_id = 'kyc-documents' and name = d->>'storage_path';

    insert into public.kyc_documents(
      submission_id, document_type, storage_path, file_name, file_size_bytes
    )
    values (
      v_submission, d->>'document_type', d->>'storage_path',
      left(coalesce(d->>'file_name','Document'), 200), v_size
    );
  end loop;

  update public.profiles
  set first_name = v_first,
      last_name = v_last,
      full_name = concat_ws(' ', v_first, nullif(trim(p_details->>'middleName'), ''), v_last),
      date_of_birth = v_dob,
      nationality = nullif(p_details->>'nationality',''),
      country = coalesce(nullif(p_details->>'country',''), 'Sierra Leone'),
      city = nullif(p_details->>'city',''),
      residential_address = trim(p_details->>'residentialAddress'),
      address = trim(p_details->>'residentialAddress'),
      updated_at = now()
  where id = v_user;

  -- Legacy profile fields represent the active role only; a secondary role
  -- submission must never overwrite an existing active dashboard's KYC data.
  if p.role::text = v_role then
    update public.profiles
    set vehicle_type = case when v_role = 'driver' then nullif(p_details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(p_details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(p_details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(p_details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(p_details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(p_details->>'businessRegNumber','') else tax_id end,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
        kyc_status = 'submitted'::public.kyc_status,
        kyc_rejection_reason = null,
        kyc_reviewed_at = null,
        kyc_reviewed_by = null,
        kyc_review_version = kyc_review_version + 1,
        updated_at = now()
    where id = v_user;
  end if;

  delete from public.matmove_kyc_drafts
  where user_id = v_user and target_role::text = v_role;

  return jsonb_build_object(
    'success', true,
    'role', v_role,
    'kyc_status', 'submitted',
    'kyc_submission_id', v_submission,
    'documents_saved', jsonb_array_length(p_documents)
  );
end;
$function$;

create or replace function public.matmove_admin_record_verified_identity(
  p_profile uuid,
  p_submission uuid,
  p_national_id text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, vault, extensions
as $function$
declare
  v_key text;
  v_national_id text;
  v_normalized text;
  v_fingerprint bytea;
  v_submission public.kyc_submissions%rowtype;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  v_national_id := btrim(coalesce(p_national_id, ''));
  v_normalized := upper(regexp_replace(v_national_id, '[[:space:]-]', '', 'g'));
  if length(v_normalized) not between 5 and 64 then
    raise exception 'INVALID: Enter the National ID number exactly as shown on the document.';
  end if;

  select * into v_submission
  from public.kyc_submissions
  where id = p_submission
    and profile_id = p_profile
    and target_role::text in ('rider','driver','merchant')
    and status::text in ('submitted','under_review')
  for update;

  if not found then
    raise exception 'CONFLICT: This role application is no longer awaiting review.';
  end if;

  select decrypted_secret into v_key
  from vault.decrypted_secrets
  where name = 'matmove_kyc_nin_encryption_key'
  limit 1;

  if v_key is null or length(v_key) < 32 then
    raise exception 'UNAVAILABLE: National ID encryption is not configured. Contact the system owner.';
  end if;

  v_fingerprint := extensions.hmac(
    convert_to(v_normalized, 'UTF8'),
    convert_to(v_key, 'UTF8'),
    'sha256'
  );

  insert into private.matmove_verified_identities (
    profile_id, source_submission_id, national_id_ciphertext,
    national_id_fingerprint, national_id_last_four, verified_by, verified_at
  )
  values (
    p_profile, p_submission,
    extensions.pgp_sym_encrypt(v_normalized, v_key, 'cipher-algo=aes256, compress-algo=0'),
    v_fingerprint, right(v_normalized, 4), auth.uid(), now()
  )
  on conflict (profile_id) do update
  set source_submission_id = excluded.source_submission_id,
      national_id_ciphertext = excluded.national_id_ciphertext,
      national_id_fingerprint = excluded.national_id_fingerprint,
      national_id_last_four = excluded.national_id_last_four,
      verified_by = excluded.verified_by,
      verified_at = excluded.verified_at;

  return jsonb_build_object(
    'success', true,
    'verified', true,
    'maskedNationalId', '••••' || right(v_normalized, 4),
    'sourceSubmissionId', p_submission
  );
exception
  when unique_violation then
    raise exception 'CONFLICT: This National ID is already linked to another MatMove identity.';
end;
$function$;

create or replace function public.matmove_review_customer_kyc(
  p_profile uuid,
  p_submission uuid,
  p_expected_version bigint,
  p_decision text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_submission public.kyc_submissions%rowtype;
  d record;
  o record;
  v_role text;
  v_types text[] := array[]::text[];
  v_reason text := btrim(coalesce(p_reason,''));
  v_version bigint;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_decision is null or p_decision not in ('approved','rejected','resubmission_required') then
    raise exception 'INVALID: Choose an approval or rejection decision.';
  end if;

  if p_decision <> 'approved' and (length(v_reason) < 3 or length(v_reason) > 2000) then
    raise exception 'INVALID: Enter a rejection reason between 3 and 2000 characters.';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_profile
  for update;

  if not found or v_profile.role is null
     or v_profile.role not in ('rider','driver','merchant') then
    raise exception 'NOT_FOUND: Customer profile not found.';
  end if;

  select * into v_submission
  from public.kyc_submissions
  where id = p_submission and profile_id = v_profile.id
  for update;

  if not found or v_submission.target_role::text not in ('rider','driver','merchant') then
    raise exception 'CONFLICT: The selected role application could not be found.';
  end if;

  if p_expected_version is null or v_submission.review_version <> p_expected_version then
    raise exception 'CONFLICT: This verification changed. Refresh the review queue.';
  end if;

  if v_submission.status::text not in ('submitted','under_review') then
    raise exception 'CONFLICT: Only a submitted role application can be reviewed.';
  end if;

  v_role := v_submission.target_role::text;

  if p_decision = 'approved' then
    if length(coalesce(v_profile.first_name,'')) < 2
       or length(coalesce(v_profile.last_name,'')) < 2
       or v_profile.date_of_birth is null
       or v_profile.date_of_birth >= current_date then
      raise exception 'INVALID: The customer must submit complete personal information.';
    end if;

    for d in
      select * from public.kyc_documents where submission_id = v_submission.id
    loop
      if left(d.storage_path, length(v_profile.id::text)+1) <> v_profile.id::text||'/'
         or d.storage_path like '%/../%' then
        raise exception 'INVALID: Document ownership could not be verified.';
      end if;

      select metadata into o
      from storage.objects
      where bucket_id = 'kyc-documents' and name = d.storage_path;

      if not found then
        raise exception 'INVALID: A submitted document is missing from storage.';
      end if;

      if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
        raise exception 'INVALID: Document size could not be verified.';
      end if;

      if (o.metadata->>'size')::bigint not between 1 and 10485760
         or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
         or (d.document_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
        raise exception 'INVALID: A submitted document is invalid.';
      end if;
      v_types := array_append(v_types, d.document_type);
    end loop;

    if not (
      'identity_front' = any(v_types)
      and 'identity_back' = any(v_types)
      and 'selfie' = any(v_types)
    ) then
      raise exception 'INVALID: Both sides of the National ID and a selfie are required.';
    end if;

    if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
      raise exception 'INVALID: A driving licence is required for Driver approval.';
    end if;

    if v_role = 'merchant'
       and coalesce(v_submission.details->>'businessType','') <> 'Digital / Online Only'
       and not ('business_document' = any(v_types)) then
      raise exception 'INVALID: A business document is required for Merchant approval.';
    end if;
  end if;

  if p_decision = 'approved' and not exists (
    select 1 from private.matmove_verified_identities i
    where i.profile_id = v_profile.id
      and i.source_submission_id = v_submission.id
      and i.verified_by is not null
  ) then
    raise exception 'INVALID: An Admin must verify and record the National ID for this exact role application before approval.';
  end if;

  v_version := v_submission.review_version + 1;

  update public.kyc_submissions
  set status = p_decision::public.kyc_status,
      rejection_reason = case when p_decision = 'approved' then null else v_reason end,
      reviewed_at = now(),
      reviewer_id = auth.uid(),
      review_version = v_version
  where id = v_submission.id;

  insert into public.user_roles(profile_id, role)
  values (v_profile.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  if p_decision = 'approved' then
    perform public.ensure_matmove_wallets(v_profile.id);
  end if;

  if v_profile.role::text = v_role then
    update public.profiles
    set kyc_status = p_decision::public.kyc_status,
        kyc_rejection_reason = case when p_decision = 'approved' then null else v_reason end,
        kyc_reviewed_at = now(),
        kyc_reviewed_by = auth.uid(),
        kyc_review_version = kyc_review_version + 1,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'business_document' order by created_at,id limit 1),
        vehicle_type = case when v_role = 'driver' then nullif(v_submission.details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(v_submission.details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(v_submission.details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(v_submission.details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(v_submission.details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(v_submission.details->>'businessRegNumber','') else tax_id end,
        updated_at = now()
    where id = v_profile.id;
  end if;

  insert into public.matmove_kyc_review_events(
    profile_id, submission_id, reviewer_id, decision, reason, review_version
  )
  values (
    v_profile.id, v_submission.id, auth.uid(), p_decision,
    case when p_decision = 'approved' then null else v_reason end, v_version
  );

  if p_decision = 'approved' then
    delete from public.matmove_kyc_drafts
    where user_id = v_profile.id and target_role::text = v_role;
  end if;

  return jsonb_build_object(
    'success', true,
    'profileId', v_profile.id,
    'submissionId', v_submission.id,
    'targetRole', v_role,
    'status', p_decision,
    'reason', case when p_decision = 'approved' then null else v_reason end,
    'reviewVersion', v_version
  );
end;
$function$;

create or replace function public.matmove_set_active_customer_role(p_role text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role,'')));
  v_status text;
  v_submission uuid;
  v_details jsonb := '{}'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;
  perform public.matmove_customer_me();

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose a valid MatMove role.';
  end if;

  select * into p from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND: Customer account not found.';
  end if;

  if not exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text = v_role
  ) then
    raise exception 'FORBIDDEN: This role is not part of your MatMove account.';
  end if;

  select s.id, s.status::text, s.details
    into v_submission, v_status, v_details
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_role in ('driver','merchant')
     and v_status is distinct from 'approved'
     and not (p.role::text = v_role and p.kyc_status::text = 'approved' and v_submission is null) then
    raise exception 'FORBIDDEN: This role must be approved by MatMove Admin before it can be activated.';
  end if;

  if v_role = p.role::text then
    return public.matmove_customer_me();
  end if;

  update public.profiles
  set role = v_role,
      kyc_status = coalesce(v_status::public.kyc_status, 'not_started'::public.kyc_status),
      kyc_rejection_reason = case when v_status in ('rejected','resubmission_required') then (
        select s.rejection_reason from public.kyc_submissions s where s.id = v_submission
      ) else null end,
      id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
      id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
      selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
      license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
      business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
      vehicle_type = case when v_role = 'driver' then nullif(v_details->>'vehicleType','') else vehicle_type end,
      plate_number = case when v_role = 'driver' then nullif(v_details->>'plateNumber','') else plate_number end,
      driver_license_no = case when v_role = 'driver' then nullif(v_details->>'driverLicenseNumber','') else driver_license_no end,
      business_name = case when v_role = 'merchant' then nullif(v_details->>'businessName','') else business_name end,
      business_type = case when v_role = 'merchant' then nullif(v_details->>'businessType','') else business_type end,
      tax_id = case when v_role = 'merchant' then nullif(v_details->>'businessRegNumber','') else tax_id end,
      updated_at = now()
  where id = p.id;

  perform public.ensure_matmove_wallets(p.id);
  return public.matmove_customer_me();
end;
$function$;

-- Merchant-only catalogue operations must require an approved Merchant application.
create or replace function public.matmove_catalog_is_merchant()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_status text;
begin
  if auth.uid() is null then return false; end if;
  if exists (
    select 1 from public.matmove_staff_access
    where id = auth.uid() and is_active and removed_at is null
  ) then return false; end if;

  select * into v_profile from public.profiles where id = auth.uid();
  if not found or v_profile.role::text <> 'merchant' then return false; end if;

  select s.status::text into v_status
  from public.kyc_submissions s
  where s.profile_id = v_profile.id and s.target_role::text = 'merchant'
  order by s.created_at desc, s.id desc limit 1;

  return coalesce(v_status, v_profile.kyc_status::text) = 'approved';
exception when others then
  return false;
end;
$function$;

-- The role-aware queue is deliberately sourced from submissions, not profiles.role.
create or replace function public.matmove_admin_kyc_queue_page(
  p_status text default 'pending',
  p_role text default 'all',
  p_search text default '',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_limit integer := coalesce(p_limit, 25);
  v_offset integer := coalesce(p_offset, 0);
  v_search text := left(btrim(coalesce(p_search, '')), 120);
  v_total integer := 0;
  v_rows jsonb := '[]'::jsonb;
  v_status_counts jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_status not in ('all','pending','approved','rejected','resubmission_required')
     or p_role not in ('all','rider','driver','merchant')
     or v_limit not between 1 and 100
     or v_offset not between 0 and 100000 then
    raise exception 'INVALID: KYC queue filters are invalid.';
  end if;

  select count(*)::integer into v_total
  from public.kyc_submissions s
  join public.profiles p on p.id = s.profile_id
  where s.target_role::text in ('rider','driver','merchant')
    and s.submitted_at is not null
    and (p_role = 'all' or s.target_role::text = p_role)
    and (
      p_status = 'all'
      or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
    )
    and (
      v_search = ''
      or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
    );

  select coalesce(jsonb_object_agg(counts.status, counts.total), '{}'::jsonb)
  into v_status_counts
  from (
    select
      case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end as status,
      count(*)::integer as total
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    group by case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end
  ) counts;

  select coalesce(
    jsonb_agg(q.row_value order by q.submitted_at desc nulls last, q.submission_id desc),
    '[]'::jsonb
  )
  into v_rows
  from (
    select
      jsonb_build_object(
        'id', s.id,
        'profile_id', p.id,
        'submission_id', s.id,
        'target_role', s.target_role::text,
        'status', case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end,
        'rejection_reason', s.rejection_reason,
        'submitted_at', s.submitted_at,
        'created_at', s.created_at,
        'review_version', s.review_version,
        'details', s.details,
        'national_id_verified', exists (
          select 1 from private.matmove_verified_identities i
          where i.profile_id = p.id and i.source_submission_id = s.id
        ),
        'masked_national_id', (
          select '••••' || i.national_id_last_four
          from private.matmove_verified_identities i
          where i.profile_id = p.id and i.source_submission_id = s.id
        ),
        'profile', to_jsonb(p) - 'passcode'
      ) as row_value,
      s.submitted_at,
      s.id as submission_id
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        p_status = 'all'
        or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
      )
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    order by s.submitted_at desc nulls last, s.id desc
    limit v_limit offset v_offset
  ) q;

  return jsonb_build_object(
    'rows', v_rows,
    'total_count', v_total,
    'status_counts', v_status_counts,
    'has_more', (v_offset + jsonb_array_length(v_rows)) < v_total
  );
end;
$function$;

revoke all on function public.matmove_customer_me() from public, anon;
revoke all on function public.matmove_save_customer_account(text,text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft(text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft() from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb) from public, anon;
revoke all on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) from public, anon;
revoke all on function public.matmove_admin_record_verified_identity(uuid,uuid,text) from public, anon;
revoke all on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) from public, anon;
revoke all on function public.matmove_set_active_customer_role(text) from public, anon;
revoke all on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) from public, anon;

grant execute on function public.matmove_customer_me() to authenticated, service_role;
grant execute on function public.matmove_save_customer_account(text,text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft(text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft() to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb) to authenticated, service_role;
grant execute on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) to authenticated, service_role;
grant execute on function public.matmove_admin_record_verified_identity(uuid,uuid,text) to authenticated, service_role;
grant execute on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) to authenticated, service_role;
grant execute on function public.matmove_set_active_customer_role(text) to authenticated, service_role;
grant execute on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
 then
    v := '+232' || substr(v,2);
  elsif v ~ '^[0-9]{8}-- This migration keeps profiles.role as the active dashboard mode for compatibility
-- with the existing ride, merchant, dispatch and wallet functions. user_roles stores
-- the complete requested/assigned role set; kyc_submissions stores approval per role.

begin;

alter table public.kyc_submissions
  add column if not exists details jsonb not null default '{}'::jsonb,
  add column if not exists review_version bigint not null default 0;

alter table public.matmove_kyc_drafts
  add column if not exists target_role public.user_role;

update public.matmove_kyc_drafts d
set target_role = (
  case
    when d.payload->>'ob_role' in ('rider','driver','merchant') then d.payload->>'ob_role'
    when p.role in ('rider','driver','merchant') then p.role
    when p.customer_onboarding_role in ('rider','driver','merchant') then p.customer_onboarding_role
    else 'rider'
  end
)::public.user_role
from public.profiles p
where p.id = d.user_id
  and d.target_role is null;

update public.matmove_kyc_drafts
set target_role = 'rider'::public.user_role
where target_role is null;

alter table public.matmove_kyc_drafts
  alter column target_role set not null;

alter table public.matmove_kyc_drafts
  drop constraint if exists matmove_kyc_drafts_pkey;

alter table public.matmove_kyc_drafts
  add constraint matmove_kyc_drafts_pkey primary key (user_id, target_role);

-- Safe compatibility backfill: only profiles with a valid customer active role
-- and no role memberships at all are backfilled. Conflicting/mixed role records
-- are intentionally left untouched for manual review.
insert into public.user_roles(profile_id, role)
select p.id, p.role::public.user_role
from public.profiles p
where p.role in ('rider','driver','merchant')
  and not exists (
    select 1 from public.user_roles ur where ur.profile_id = p.id
  )
on conflict (profile_id, role) do nothing;

create or replace function public.matmove_customer_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_roles jsonb := '[]'::jsonb;
  v_role_statuses jsonb := '{}'::jsonb;
  v_active_status text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot use the Customer Portal.';
    end if;
  end if;

  select * into p from public.profiles where id = auth.uid();
  if not found then
    return null;
  end if;

  if p.role is not null and p.role not in ('rider','driver','merchant') then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  if exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text not in ('rider','driver','merchant')
  ) then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  select coalesce(
    jsonb_agg(r.role::text order by (r.role::text = p.role::text) desc, r.role::text),
    '[]'::jsonb
  )
  into v_roles
  from public.user_roles r
  where r.profile_id = p.id
    and r.role::text in ('rider','driver','merchant');

  if jsonb_array_length(v_roles) = 0 and p.role in ('rider','driver','merchant') then
    v_roles := jsonb_build_array(p.role::text);
  end if;

  if p.role is null or not (v_roles ? p.role::text) then
    raise exception 'CONFLICT: Your active Customer role needs support review.';
  end if;

  select coalesce(jsonb_object_agg(x.role, x.status), '{}'::jsonb)
  into v_role_statuses
  from (
    select
      r.role::text as role,
      coalesce(
        (
          select s.status::text
          from public.kyc_submissions s
          where s.profile_id = p.id
            and s.target_role::text = r.role::text
          order by s.created_at desc, s.id desc
          limit 1
        ),
        case
          when r.role::text = p.role::text then coalesce(p.kyc_status::text, 'not_started')
          else 'not_started'
        end
      ) as status
    from public.user_roles r
    where r.profile_id = p.id
      and r.role::text in ('rider','driver','merchant')
  ) x;

  if not (v_role_statuses ? p.role::text) then
    v_role_statuses := v_role_statuses || jsonb_build_object(
      p.role::text, coalesce(p.kyc_status::text, 'not_started')
    );
  end if;

  v_active_status := coalesce(v_role_statuses->>p.role::text, p.kyc_status::text, 'not_started');

  return jsonb_build_object(
    'user', jsonb_build_object(
      'id', p.id,
      'email', p.email,
      'phone', coalesce(p.phone, ''),
      'firstName', coalesce(p.first_name, ''),
      'lastName', coalesce(p.last_name, '')
    ),
    'roles', v_roles,
    'activeRole', p.role::text,
    'roleStatuses', v_role_statuses,
    'kycStatus', v_active_status
  );
end;
$function$;

create or replace function public.matmove_save_customer_account(p_role text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  u auth.users%rowtype;
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_phone text;
  v_active_role text;
  v_role_count integer := 0;
  v_existing_phone text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in before completing your account.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot create a Customer account.';
    end if;
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose rider, driver or merchant.';
  end if;

  select * into u from auth.users where id = auth.uid() for update;
  if not found or nullif(u.email, '') is null then
    raise exception 'FORBIDDEN: An authenticated email account is required.';
  end if;

  v_phone := public.matmove_customer_phone(p_phone);
  if v_phone is null then
    raise exception 'INVALID: Enter a valid phone number, for example +232 76 000 000.';
  end if;

  if exists (
    select 1 from public.profiles other
    where other.id <> u.id
      and public.matmove_customer_phone_match(coalesce(nullif(other.phone,''), other.phone_number)) = v_phone
  ) then
    raise exception 'CONFLICT: This phone number is already registered. Sign in to that account or use another number.';
  end if;

  select * into p from public.profiles where id = u.id for update;

  if not found then
    v_active_role := v_role;
    insert into public.profiles(
      id, email, phone, phone_number, role, kyc_status,
      customer_onboarding_role, customer_account_started_at, updated_at
    )
    values (
      u.id, u.email, v_phone, v_phone, v_active_role, 'not_started',
      v_active_role, now(), now()
    );
  else
    if p.role is not null and p.role not in ('rider','driver','merchant') then
      raise exception 'FORBIDDEN: Administrative accounts cannot be converted here.';
    end if;

    if exists (
      select 1 from public.user_roles
      where profile_id = u.id and role::text not in ('rider','driver','merchant')
    ) then
      raise exception 'FORBIDDEN: Administrative roles cannot be changed here.';
    end if;

    select count(*) into v_role_count
    from public.user_roles where profile_id = u.id;

    if nullif(trim(coalesce(p.phone,'')), '') is not null
       or nullif(trim(coalesce(p.phone_number,'')), '') is not null then
      v_existing_phone := public.matmove_customer_phone(coalesce(nullif(p.phone,''), p.phone_number));
      if v_existing_phone is distinct from v_phone then
        raise exception 'LOCKED: Your MatMove phone number is already linked. Contact support to change it.';
      end if;
    end if;

    if p.role in ('rider','driver','merchant') then
      v_active_role := p.role;
    elsif v_role_count = 1 then
      select role::text into v_active_role
      from public.user_roles where profile_id = u.id limit 1;
    elsif v_role_count = 0 then
      v_active_role := v_role;
    else
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    if v_active_role not in ('rider','driver','merchant') then
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    update public.profiles
    set email = coalesce(nullif(email,''), u.email),
        phone = coalesce(nullif(phone,''), v_phone),
        phone_number = coalesce(nullif(phone_number,''), v_phone),
        role = v_active_role,
        customer_onboarding_role = coalesce(customer_onboarding_role, v_active_role),
        customer_account_started_at = coalesce(customer_account_started_at, now()),
        updated_at = now()
    where id = u.id;
  end if;

  -- The active role is always retained. A newly requested role is added; it
  -- never replaces another customer role or changes the active dashboard.
  insert into public.user_roles(profile_id, role)
  values (u.id, v_active_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  insert into public.user_roles(profile_id, role)
  values (u.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  perform public.ensure_matmove_wallets(u.id);

  return public.matmove_customer_me();
end;
$function$;

create or replace function public.matmove_customer_kyc_draft(p_role text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  d public.matmove_kyc_drafts%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_status text;
  v_reason text;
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

  select * into p from public.profiles where id = auth.uid();
  select s.status::text, s.rejection_reason
    into v_status, v_reason
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_status is null and p.role = v_role then
    v_status := coalesce(p.kyc_status::text, 'not_started');
    v_reason := p.kyc_rejection_reason;
  end if;

  select * into d
  from public.matmove_kyc_drafts
  where user_id = p.id and target_role::text = v_role;

  return jsonb_build_object(
    'locked', v_status in ('approved','submitted','under_review'),
    'status', coalesce(v_status, 'not_started'),
    'reason', v_reason,
    'reviewVersion', coalesce(d.version, 0),
    'role', v_role,
    'payload', case when v_status in ('approved','submitted','under_review') then null else coalesce(d.payload, '{}'::jsonb) end,
    'step', coalesce(d.step, 'personal'),
    'version', coalesce(d.version, 0),
    'updatedAt', d.updated_at
  );
end;
$function$;

create or replace function public.matmove_customer_kyc_draft()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_customer_kyc_draft(v_role);
end;
$function$;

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

  v_payload := p_payload || jsonb_build_object('ob_role', v_role);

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

create or replace function public.matmove_save_kyc_draft(p_expected bigint, p_step text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_save_kyc_draft(p_expected, p_step, p_payload, v_role);
end;
$function$;

create or replace function public.matmove_submit_customer_kyc(
  p_role text,
  p_details jsonb,
  p_documents jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user uuid := auth.uid();
  v_role text := lower(trim(coalesce(p_role, '')));
  p public.profiles%rowtype;
  v_submission uuid;
  v_prior_status text;
  d jsonb;
  o record;
  v_types text[] := array[]::text[];
  v_paths text[] := array[]::text[];
  v_path text;
  v_type text;
  v_size bigint;
  v_dob date;
  v_phone text;
  v_first text;
  v_last text;
  v_details jsonb;
begin
  if v_user is null then
    raise exception 'FORBIDDEN: Sign in before submitting KYC.';
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose Rider, Driver or Merchant.';
  end if;

  perform 1 from auth.users where id = v_user for update;
  if jsonb_typeof(p_details) is distinct from 'object'
     or jsonb_typeof(p_documents) is distinct from 'array' then
    raise exception 'INVALID: Personal details and uploaded documents are required.';
  end if;

  v_first := trim(coalesce(p_details->>'firstName',''));
  v_last := trim(coalesce(p_details->>'lastName',''));
  if length(v_first) < 2 or length(v_first) > 100
     or length(v_last) < 2 or length(v_last) > 100 then
    raise exception 'INVALID: Enter your first and last name.';
  end if;

  begin
    v_dob := (p_details->>'dateOfBirth')::date;
  exception when others then
    raise exception 'INVALID: Enter a valid date of birth.';
  end;

  if v_dob is null or v_dob >= current_date or v_dob < date '1900-01-01' then
    raise exception 'INVALID: Enter your actual date of birth.';
  end if;

  if length(trim(coalesce(p_details->>'residentialAddress',''))) < 5 then
    raise exception 'INVALID: Enter your residential address.';
  end if;

  v_phone := public.matmove_customer_phone(p_details->>'phone');
  perform public.matmove_save_customer_account(v_role, v_phone);

  select * into p from public.profiles where id = v_user for update;
  select s.status::text into v_prior_status
  from public.kyc_submissions s
  where s.profile_id = v_user and s.target_role::text = v_role
  order by s.created_at desc, s.id desc limit 1;

  if v_prior_status = 'approved' then
    select id into v_submission
    from public.kyc_submissions
    where profile_id = v_user and target_role::text = v_role and status::text = 'approved'
    order by created_at desc, id desc limit 1;
    return jsonb_build_object(
      'success', true, 'role', v_role, 'kyc_status', 'approved',
      'kyc_submission_id', v_submission, 'already_approved', true
    );
  end if;

  if v_prior_status in ('submitted','under_review') then
    raise exception 'LOCKED: Your % verification is already awaiting Admin review.', v_role;
  end if;

  if jsonb_array_length(p_documents) < 3 or jsonb_array_length(p_documents) > 12 then
    raise exception 'INVALID: Upload both sides of your National ID and a selfie.';
  end if;

  for d in select value from jsonb_array_elements(p_documents) loop
    v_path := d->>'storage_path';
    v_type := d->>'document_type';

    if v_type is null or v_type not in (
      'identity_front','identity_back','drivers_license_front',
      'drivers_license_back','business_document','selfie'
    ) then
      raise exception 'INVALID: Unsupported KYC document type.';
    end if;

    if v_path is null or left(v_path, length(v_user::text)+1) <> v_user::text||'/'
       or v_path like '%/../%' or v_path = any(v_paths) then
      raise exception 'INVALID: Each document must be a distinct upload belonging to your account.';
    end if;

    select metadata into o
    from storage.objects
    where bucket_id = 'kyc-documents' and name = v_path;
    if not found then
      raise exception 'INVALID: An upload could not be verified. Upload it again before submitting.';
    end if;

    if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
      raise exception 'INVALID: Uploaded file size could not be verified.';
    end if;

    v_size := (o.metadata->>'size')::bigint;
    if v_size < 1 or v_size > 10485760
       or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
       or (v_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
      raise exception 'INVALID: Use supported images or PDF files, up to 10 MB; the selfie must be an image.';
    end if;

    v_paths := array_append(v_paths, v_path);
    v_types := array_append(v_types, v_type);
  end loop;

  if not ('identity_front' = any(v_types) and 'identity_back' = any(v_types) and 'selfie' = any(v_types)) then
    raise exception 'INVALID: Every role must submit National ID front, National ID back and a selfie.';
  end if;

  if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
    raise exception 'INVALID: Driver applicants must also upload the driving licence.';
  end if;

  if v_role = 'merchant'
     and coalesce(p_details->>'businessType','') <> 'Digital / Online Only'
     and not ('business_document' = any(v_types)) then
    raise exception 'INVALID: Merchant applicants must also upload their business document.';
  end if;

  v_details := p_details - 'idNumber' - 'nationalId' - 'nin' - 'passcode' - 'password';

  select id into v_submission
  from public.kyc_submissions
  where profile_id = v_user
    and target_role::text = v_role
    and status::text = 'draft'
  order by created_at desc, id desc
  limit 1;

  if v_submission is null then
    insert into public.kyc_submissions(
      profile_id, target_role, status, submitted_at, details, review_version
    )
    values (
      v_user, v_role::public.user_role, 'submitted'::public.kyc_status,
      now(), v_details, 0
    )
    returning id into v_submission;
  else
    update public.kyc_submissions
    set status = 'submitted'::public.kyc_status,
        submitted_at = now(),
        details = v_details,
        rejection_reason = null,
        reviewed_at = null,
        reviewer_id = null
    where id = v_submission;
  end if;

  delete from public.kyc_documents where submission_id = v_submission;

  for d in select value from jsonb_array_elements(p_documents) loop
    select (metadata->>'size')::bigint into v_size
    from storage.objects
    where bucket_id = 'kyc-documents' and name = d->>'storage_path';

    insert into public.kyc_documents(
      submission_id, document_type, storage_path, file_name, file_size_bytes
    )
    values (
      v_submission, d->>'document_type', d->>'storage_path',
      left(coalesce(d->>'file_name','Document'), 200), v_size
    );
  end loop;

  update public.profiles
  set first_name = v_first,
      last_name = v_last,
      full_name = concat_ws(' ', v_first, nullif(trim(p_details->>'middleName'), ''), v_last),
      date_of_birth = v_dob,
      nationality = nullif(p_details->>'nationality',''),
      country = coalesce(nullif(p_details->>'country',''), 'Sierra Leone'),
      city = nullif(p_details->>'city',''),
      residential_address = trim(p_details->>'residentialAddress'),
      address = trim(p_details->>'residentialAddress'),
      updated_at = now()
  where id = v_user;

  -- Legacy profile fields represent the active role only; a secondary role
  -- submission must never overwrite an existing active dashboard's KYC data.
  if p.role::text = v_role then
    update public.profiles
    set vehicle_type = case when v_role = 'driver' then nullif(p_details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(p_details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(p_details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(p_details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(p_details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(p_details->>'businessRegNumber','') else tax_id end,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
        kyc_status = 'submitted'::public.kyc_status,
        kyc_rejection_reason = null,
        kyc_reviewed_at = null,
        kyc_reviewed_by = null,
        kyc_review_version = kyc_review_version + 1,
        updated_at = now()
    where id = v_user;
  end if;

  delete from public.matmove_kyc_drafts
  where user_id = v_user and target_role::text = v_role;

  return jsonb_build_object(
    'success', true,
    'role', v_role,
    'kyc_status', 'submitted',
    'kyc_submission_id', v_submission,
    'documents_saved', jsonb_array_length(p_documents)
  );
end;
$function$;

create or replace function public.matmove_review_customer_kyc(
  p_profile uuid,
  p_submission uuid,
  p_expected_version bigint,
  p_decision text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_submission public.kyc_submissions%rowtype;
  d record;
  o record;
  v_role text;
  v_types text[] := array[]::text[];
  v_reason text := btrim(coalesce(p_reason,''));
  v_version bigint;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_decision is null or p_decision not in ('approved','rejected','resubmission_required') then
    raise exception 'INVALID: Choose an approval or rejection decision.';
  end if;

  if p_decision <> 'approved' and (length(v_reason) < 3 or length(v_reason) > 2000) then
    raise exception 'INVALID: Enter a rejection reason between 3 and 2000 characters.';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_profile
  for update;

  if not found or v_profile.role is null
     or v_profile.role not in ('rider','driver','merchant') then
    raise exception 'NOT_FOUND: Customer profile not found.';
  end if;

  select * into v_submission
  from public.kyc_submissions
  where id = p_submission and profile_id = v_profile.id
  for update;

  if not found or v_submission.target_role::text not in ('rider','driver','merchant') then
    raise exception 'CONFLICT: The selected role application could not be found.';
  end if;

  if p_expected_version is null or v_submission.review_version <> p_expected_version then
    raise exception 'CONFLICT: This verification changed. Refresh the review queue.';
  end if;

  if v_submission.status::text not in ('submitted','under_review') then
    raise exception 'CONFLICT: Only a submitted role application can be reviewed.';
  end if;

  v_role := v_submission.target_role::text;

  if p_decision = 'approved' then
    if length(coalesce(v_profile.first_name,'')) < 2
       or length(coalesce(v_profile.last_name,'')) < 2
       or v_profile.date_of_birth is null
       or v_profile.date_of_birth >= current_date then
      raise exception 'INVALID: The customer must submit complete personal information.';
    end if;

    for d in
      select * from public.kyc_documents where submission_id = v_submission.id
    loop
      if left(d.storage_path, length(v_profile.id::text)+1) <> v_profile.id::text||'/'
         or d.storage_path like '%/../%' then
        raise exception 'INVALID: Document ownership could not be verified.';
      end if;

      select metadata into o
      from storage.objects
      where bucket_id = 'kyc-documents' and name = d.storage_path;

      if not found then
        raise exception 'INVALID: A submitted document is missing from storage.';
      end if;

      if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
        raise exception 'INVALID: Document size could not be verified.';
      end if;

      if (o.metadata->>'size')::bigint not between 1 and 10485760
         or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
         or (d.document_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
        raise exception 'INVALID: A submitted document is invalid.';
      end if;
      v_types := array_append(v_types, d.document_type);
    end loop;

    if not (
      'identity_front' = any(v_types)
      and 'identity_back' = any(v_types)
      and 'selfie' = any(v_types)
    ) then
      raise exception 'INVALID: Both sides of the National ID and a selfie are required.';
    end if;

    if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
      raise exception 'INVALID: A driving licence is required for Driver approval.';
    end if;

    if v_role = 'merchant'
       and coalesce(v_submission.details->>'businessType','') <> 'Digital / Online Only'
       and not ('business_document' = any(v_types)) then
      raise exception 'INVALID: A business document is required for Merchant approval.';
    end if;
  end if;

  v_version := v_submission.review_version + 1;

  update public.kyc_submissions
  set status = p_decision::public.kyc_status,
      rejection_reason = case when p_decision = 'approved' then null else v_reason end,
      reviewed_at = now(),
      reviewer_id = auth.uid(),
      review_version = v_version
  where id = v_submission.id;

  insert into public.user_roles(profile_id, role)
  values (v_profile.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  if p_decision = 'approved' then
    perform public.ensure_matmove_wallets(v_profile.id);
  end if;

  if v_profile.role::text = v_role then
    update public.profiles
    set kyc_status = p_decision::public.kyc_status,
        kyc_rejection_reason = case when p_decision = 'approved' then null else v_reason end,
        kyc_reviewed_at = now(),
        kyc_reviewed_by = auth.uid(),
        kyc_review_version = kyc_review_version + 1,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'business_document' order by created_at,id limit 1),
        vehicle_type = case when v_role = 'driver' then nullif(v_submission.details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(v_submission.details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(v_submission.details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(v_submission.details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(v_submission.details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(v_submission.details->>'businessRegNumber','') else tax_id end,
        updated_at = now()
    where id = v_profile.id;
  end if;

  insert into public.matmove_kyc_review_events(
    profile_id, submission_id, reviewer_id, decision, reason, review_version
  )
  values (
    v_profile.id, v_submission.id, auth.uid(), p_decision,
    case when p_decision = 'approved' then null else v_reason end, v_version
  );

  if p_decision = 'approved' then
    delete from public.matmove_kyc_drafts
    where user_id = v_profile.id and target_role::text = v_role;
  end if;

  return jsonb_build_object(
    'success', true,
    'profileId', v_profile.id,
    'submissionId', v_submission.id,
    'targetRole', v_role,
    'status', p_decision,
    'reason', case when p_decision = 'approved' then null else v_reason end,
    'reviewVersion', v_version
  );
end;
$function$;

create or replace function public.matmove_set_active_customer_role(p_role text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role,'')));
  v_status text;
  v_submission uuid;
  v_details jsonb := '{}'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;
  perform public.matmove_customer_me();

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose a valid MatMove role.';
  end if;

  select * into p from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND: Customer account not found.';
  end if;

  if not exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text = v_role
  ) then
    raise exception 'FORBIDDEN: This role is not part of your MatMove account.';
  end if;

  select s.id, s.status::text, s.details
    into v_submission, v_status, v_details
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_role in ('driver','merchant')
     and v_status is distinct from 'approved'
     and not (p.role::text = v_role and p.kyc_status::text = 'approved' and v_submission is null) then
    raise exception 'FORBIDDEN: This role must be approved by MatMove Admin before it can be activated.';
  end if;

  if v_role = p.role::text then
    return public.matmove_customer_me();
  end if;

  update public.profiles
  set role = v_role,
      kyc_status = coalesce(v_status::public.kyc_status, 'not_started'::public.kyc_status),
      kyc_rejection_reason = case when v_status in ('rejected','resubmission_required') then (
        select s.rejection_reason from public.kyc_submissions s where s.id = v_submission
      ) else null end,
      id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
      id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
      selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
      license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
      business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
      vehicle_type = case when v_role = 'driver' then nullif(v_details->>'vehicleType','') else vehicle_type end,
      plate_number = case when v_role = 'driver' then nullif(v_details->>'plateNumber','') else plate_number end,
      driver_license_no = case when v_role = 'driver' then nullif(v_details->>'driverLicenseNumber','') else driver_license_no end,
      business_name = case when v_role = 'merchant' then nullif(v_details->>'businessName','') else business_name end,
      business_type = case when v_role = 'merchant' then nullif(v_details->>'businessType','') else business_type end,
      tax_id = case when v_role = 'merchant' then nullif(v_details->>'businessRegNumber','') else tax_id end,
      updated_at = now()
  where id = p.id;

  perform public.ensure_matmove_wallets(p.id);
  return public.matmove_customer_me();
end;
$function$;

-- Merchant-only catalogue operations must require an approved Merchant application.
create or replace function public.matmove_catalog_is_merchant()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_status text;
begin
  if auth.uid() is null then return false; end if;
  if exists (
    select 1 from public.matmove_staff_access
    where id = auth.uid() and is_active and removed_at is null
  ) then return false; end if;

  select * into v_profile from public.profiles where id = auth.uid();
  if not found or v_profile.role::text <> 'merchant' then return false; end if;

  select s.status::text into v_status
  from public.kyc_submissions s
  where s.profile_id = v_profile.id and s.target_role::text = 'merchant'
  order by s.created_at desc, s.id desc limit 1;

  return coalesce(v_status, v_profile.kyc_status::text) = 'approved';
exception when others then
  return false;
end;
$function$;

-- The role-aware queue is deliberately sourced from submissions, not profiles.role.
create or replace function public.matmove_admin_kyc_queue_page(
  p_status text default 'pending',
  p_role text default 'all',
  p_search text default '',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_limit integer := coalesce(p_limit, 25);
  v_offset integer := coalesce(p_offset, 0);
  v_search text := left(btrim(coalesce(p_search, '')), 120);
  v_total integer := 0;
  v_rows jsonb := '[]'::jsonb;
  v_status_counts jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_status not in ('all','pending','approved','rejected','resubmission_required')
     or p_role not in ('all','rider','driver','merchant')
     or v_limit not between 1 and 100
     or v_offset not between 0 and 100000 then
    raise exception 'INVALID: KYC queue filters are invalid.';
  end if;

  select count(*)::integer into v_total
  from public.kyc_submissions s
  join public.profiles p on p.id = s.profile_id
  where s.target_role::text in ('rider','driver','merchant')
    and s.submitted_at is not null
    and (p_role = 'all' or s.target_role::text = p_role)
    and (
      p_status = 'all'
      or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
    )
    and (
      v_search = ''
      or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
    );

  select coalesce(jsonb_object_agg(counts.status, counts.total), '{}'::jsonb)
  into v_status_counts
  from (
    select
      case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end as status,
      count(*)::integer as total
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    group by case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end
  ) counts;

  select coalesce(
    jsonb_agg(q.row_value order by q.submitted_at desc nulls last, q.submission_id desc),
    '[]'::jsonb
  )
  into v_rows
  from (
    select
      jsonb_build_object(
        'id', s.id,
        'profile_id', p.id,
        'submission_id', s.id,
        'target_role', s.target_role::text,
        'status', case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end,
        'rejection_reason', s.rejection_reason,
        'submitted_at', s.submitted_at,
        'created_at', s.created_at,
        'review_version', s.review_version,
        'details', s.details,
        'profile', to_jsonb(p) - 'passcode'
      ) as row_value,
      s.submitted_at,
      s.id as submission_id
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        p_status = 'all'
        or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
      )
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    order by s.submitted_at desc nulls last, s.id desc
    limit v_limit offset v_offset
  ) q;

  return jsonb_build_object(
    'rows', v_rows,
    'total_count', v_total,
    'status_counts', v_status_counts,
    'has_more', (v_offset + jsonb_array_length(v_rows)) < v_total
  );
end;
$function$;

revoke all on function public.matmove_customer_me() from public, anon;
revoke all on function public.matmove_save_customer_account(text,text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft(text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft() from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb) from public, anon;
revoke all on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) from public, anon;
revoke all on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) from public, anon;
revoke all on function public.matmove_set_active_customer_role(text) from public, anon;
revoke all on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) from public, anon;

grant execute on function public.matmove_customer_me() to authenticated, service_role;
grant execute on function public.matmove_save_customer_account(text,text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft(text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft() to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb) to authenticated, service_role;
grant execute on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) to authenticated, service_role;
grant execute on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) to authenticated, service_role;
grant execute on function public.matmove_set_active_customer_role(text) to authenticated, service_role;
grant execute on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
 then
    v := '+232' || v;
  elsif v ~ '^232[0-9]{8}-- This migration keeps profiles.role as the active dashboard mode for compatibility
-- with the existing ride, merchant, dispatch and wallet functions. user_roles stores
-- the complete requested/assigned role set; kyc_submissions stores approval per role.

begin;

alter table public.kyc_submissions
  add column if not exists details jsonb not null default '{}'::jsonb,
  add column if not exists review_version bigint not null default 0;

alter table public.matmove_kyc_drafts
  add column if not exists target_role public.user_role;

update public.matmove_kyc_drafts d
set target_role = (
  case
    when d.payload->>'ob_role' in ('rider','driver','merchant') then d.payload->>'ob_role'
    when p.role in ('rider','driver','merchant') then p.role
    when p.customer_onboarding_role in ('rider','driver','merchant') then p.customer_onboarding_role
    else 'rider'
  end
)::public.user_role
from public.profiles p
where p.id = d.user_id
  and d.target_role is null;

update public.matmove_kyc_drafts
set target_role = 'rider'::public.user_role
where target_role is null;

alter table public.matmove_kyc_drafts
  alter column target_role set not null;

alter table public.matmove_kyc_drafts
  drop constraint if exists matmove_kyc_drafts_pkey;

alter table public.matmove_kyc_drafts
  add constraint matmove_kyc_drafts_pkey primary key (user_id, target_role);

-- Safe compatibility backfill: only profiles with a valid customer active role
-- and no role memberships at all are backfilled. Conflicting/mixed role records
-- are intentionally left untouched for manual review.
insert into public.user_roles(profile_id, role)
select p.id, p.role::public.user_role
from public.profiles p
where p.role in ('rider','driver','merchant')
  and not exists (
    select 1 from public.user_roles ur where ur.profile_id = p.id
  )
on conflict (profile_id, role) do nothing;

create or replace function public.matmove_customer_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_roles jsonb := '[]'::jsonb;
  v_role_statuses jsonb := '{}'::jsonb;
  v_active_status text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot use the Customer Portal.';
    end if;
  end if;

  select * into p from public.profiles where id = auth.uid();
  if not found then
    return null;
  end if;

  if p.role is not null and p.role not in ('rider','driver','merchant') then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  if exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text not in ('rider','driver','merchant')
  ) then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  select coalesce(
    jsonb_agg(r.role::text order by (r.role::text = p.role::text) desc, r.role::text),
    '[]'::jsonb
  )
  into v_roles
  from public.user_roles r
  where r.profile_id = p.id
    and r.role::text in ('rider','driver','merchant');

  if jsonb_array_length(v_roles) = 0 and p.role in ('rider','driver','merchant') then
    v_roles := jsonb_build_array(p.role::text);
  end if;

  if p.role is null or not (v_roles ? p.role::text) then
    raise exception 'CONFLICT: Your active Customer role needs support review.';
  end if;

  select coalesce(jsonb_object_agg(x.role, x.status), '{}'::jsonb)
  into v_role_statuses
  from (
    select
      r.role::text as role,
      coalesce(
        (
          select s.status::text
          from public.kyc_submissions s
          where s.profile_id = p.id
            and s.target_role::text = r.role::text
          order by s.created_at desc, s.id desc
          limit 1
        ),
        case
          when r.role::text = p.role::text then coalesce(p.kyc_status::text, 'not_started')
          else 'not_started'
        end
      ) as status
    from public.user_roles r
    where r.profile_id = p.id
      and r.role::text in ('rider','driver','merchant')
  ) x;

  if not (v_role_statuses ? p.role::text) then
    v_role_statuses := v_role_statuses || jsonb_build_object(
      p.role::text, coalesce(p.kyc_status::text, 'not_started')
    );
  end if;

  v_active_status := coalesce(v_role_statuses->>p.role::text, p.kyc_status::text, 'not_started');

  return jsonb_build_object(
    'user', jsonb_build_object(
      'id', p.id,
      'email', p.email,
      'phone', coalesce(p.phone, ''),
      'firstName', coalesce(p.first_name, ''),
      'lastName', coalesce(p.last_name, '')
    ),
    'roles', v_roles,
    'activeRole', p.role::text,
    'roleStatuses', v_role_statuses,
    'kycStatus', v_active_status
  );
end;
$function$;

create or replace function public.matmove_save_customer_account(p_role text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  u auth.users%rowtype;
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_phone text;
  v_active_role text;
  v_role_count integer := 0;
  v_existing_phone text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in before completing your account.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot create a Customer account.';
    end if;
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose rider, driver or merchant.';
  end if;

  select * into u from auth.users where id = auth.uid() for update;
  if not found or nullif(u.email, '') is null then
    raise exception 'FORBIDDEN: An authenticated email account is required.';
  end if;

  v_phone := public.matmove_customer_phone(p_phone);
  if v_phone is null then
    raise exception 'INVALID: Enter a valid phone number, for example +232 76 000 000.';
  end if;

  if exists (
    select 1 from public.profiles other
    where other.id <> u.id
      and public.matmove_customer_phone_match(coalesce(nullif(other.phone,''), other.phone_number)) = v_phone
  ) then
    raise exception 'CONFLICT: This phone number is already registered. Sign in to that account or use another number.';
  end if;

  select * into p from public.profiles where id = u.id for update;

  if not found then
    v_active_role := v_role;
    insert into public.profiles(
      id, email, phone, phone_number, role, kyc_status,
      customer_onboarding_role, customer_account_started_at, updated_at
    )
    values (
      u.id, u.email, v_phone, v_phone, v_active_role, 'not_started',
      v_active_role, now(), now()
    );
  else
    if p.role is not null and p.role not in ('rider','driver','merchant') then
      raise exception 'FORBIDDEN: Administrative accounts cannot be converted here.';
    end if;

    if exists (
      select 1 from public.user_roles
      where profile_id = u.id and role::text not in ('rider','driver','merchant')
    ) then
      raise exception 'FORBIDDEN: Administrative roles cannot be changed here.';
    end if;

    select count(*) into v_role_count
    from public.user_roles where profile_id = u.id;

    if nullif(trim(coalesce(p.phone,'')), '') is not null
       or nullif(trim(coalesce(p.phone_number,'')), '') is not null then
      v_existing_phone := public.matmove_customer_phone(coalesce(nullif(p.phone,''), p.phone_number));
      if v_existing_phone is distinct from v_phone then
        raise exception 'LOCKED: Your MatMove phone number is already linked. Contact support to change it.';
      end if;
    end if;

    if p.role in ('rider','driver','merchant') then
      v_active_role := p.role;
    elsif v_role_count = 1 then
      select role::text into v_active_role
      from public.user_roles where profile_id = u.id limit 1;
    elsif v_role_count = 0 then
      v_active_role := v_role;
    else
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    if v_active_role not in ('rider','driver','merchant') then
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    update public.profiles
    set email = coalesce(nullif(email,''), u.email),
        phone = coalesce(nullif(phone,''), v_phone),
        phone_number = coalesce(nullif(phone_number,''), v_phone),
        role = v_active_role,
        customer_onboarding_role = coalesce(customer_onboarding_role, v_active_role),
        customer_account_started_at = coalesce(customer_account_started_at, now()),
        updated_at = now()
    where id = u.id;
  end if;

  -- The active role is always retained. A newly requested role is added; it
  -- never replaces another customer role or changes the active dashboard.
  insert into public.user_roles(profile_id, role)
  values (u.id, v_active_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  insert into public.user_roles(profile_id, role)
  values (u.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  perform public.ensure_matmove_wallets(u.id);

  return public.matmove_customer_me();
end;
$function$;

create or replace function public.matmove_customer_kyc_draft(p_role text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  d public.matmove_kyc_drafts%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_status text;
  v_reason text;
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

  select * into p from public.profiles where id = auth.uid();
  select s.status::text, s.rejection_reason
    into v_status, v_reason
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_status is null and p.role = v_role then
    v_status := coalesce(p.kyc_status::text, 'not_started');
    v_reason := p.kyc_rejection_reason;
  end if;

  select * into d
  from public.matmove_kyc_drafts
  where user_id = p.id and target_role::text = v_role;

  return jsonb_build_object(
    'locked', v_status in ('approved','submitted','under_review'),
    'status', coalesce(v_status, 'not_started'),
    'reason', v_reason,
    'reviewVersion', coalesce(d.version, 0),
    'role', v_role,
    'payload', case when v_status in ('approved','submitted','under_review') then null else coalesce(d.payload, '{}'::jsonb) end,
    'step', coalesce(d.step, 'personal'),
    'version', coalesce(d.version, 0),
    'updatedAt', d.updated_at
  );
end;
$function$;

create or replace function public.matmove_customer_kyc_draft()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_customer_kyc_draft(v_role);
end;
$function$;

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

  v_payload := p_payload || jsonb_build_object('ob_role', v_role);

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

create or replace function public.matmove_save_kyc_draft(p_expected bigint, p_step text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_save_kyc_draft(p_expected, p_step, p_payload, v_role);
end;
$function$;

create or replace function public.matmove_submit_customer_kyc(
  p_role text,
  p_details jsonb,
  p_documents jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user uuid := auth.uid();
  v_role text := lower(trim(coalesce(p_role, '')));
  p public.profiles%rowtype;
  v_submission uuid;
  v_prior_status text;
  d jsonb;
  o record;
  v_types text[] := array[]::text[];
  v_paths text[] := array[]::text[];
  v_path text;
  v_type text;
  v_size bigint;
  v_dob date;
  v_phone text;
  v_first text;
  v_last text;
  v_details jsonb;
begin
  if v_user is null then
    raise exception 'FORBIDDEN: Sign in before submitting KYC.';
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose Rider, Driver or Merchant.';
  end if;

  perform 1 from auth.users where id = v_user for update;
  if jsonb_typeof(p_details) is distinct from 'object'
     or jsonb_typeof(p_documents) is distinct from 'array' then
    raise exception 'INVALID: Personal details and uploaded documents are required.';
  end if;

  v_first := trim(coalesce(p_details->>'firstName',''));
  v_last := trim(coalesce(p_details->>'lastName',''));
  if length(v_first) < 2 or length(v_first) > 100
     or length(v_last) < 2 or length(v_last) > 100 then
    raise exception 'INVALID: Enter your first and last name.';
  end if;

  begin
    v_dob := (p_details->>'dateOfBirth')::date;
  exception when others then
    raise exception 'INVALID: Enter a valid date of birth.';
  end;

  if v_dob is null or v_dob >= current_date or v_dob < date '1900-01-01' then
    raise exception 'INVALID: Enter your actual date of birth.';
  end if;

  if length(trim(coalesce(p_details->>'residentialAddress',''))) < 5 then
    raise exception 'INVALID: Enter your residential address.';
  end if;

  v_phone := public.matmove_customer_phone(p_details->>'phone');
  perform public.matmove_save_customer_account(v_role, v_phone);

  select * into p from public.profiles where id = v_user for update;
  select s.status::text into v_prior_status
  from public.kyc_submissions s
  where s.profile_id = v_user and s.target_role::text = v_role
  order by s.created_at desc, s.id desc limit 1;

  if v_prior_status = 'approved' then
    select id into v_submission
    from public.kyc_submissions
    where profile_id = v_user and target_role::text = v_role and status::text = 'approved'
    order by created_at desc, id desc limit 1;
    return jsonb_build_object(
      'success', true, 'role', v_role, 'kyc_status', 'approved',
      'kyc_submission_id', v_submission, 'already_approved', true
    );
  end if;

  if v_prior_status in ('submitted','under_review') then
    raise exception 'LOCKED: Your % verification is already awaiting Admin review.', v_role;
  end if;

  if jsonb_array_length(p_documents) < 3 or jsonb_array_length(p_documents) > 12 then
    raise exception 'INVALID: Upload both sides of your National ID and a selfie.';
  end if;

  for d in select value from jsonb_array_elements(p_documents) loop
    v_path := d->>'storage_path';
    v_type := d->>'document_type';

    if v_type is null or v_type not in (
      'identity_front','identity_back','drivers_license_front',
      'drivers_license_back','business_document','selfie'
    ) then
      raise exception 'INVALID: Unsupported KYC document type.';
    end if;

    if v_path is null or left(v_path, length(v_user::text)+1) <> v_user::text||'/'
       or v_path like '%/../%' or v_path = any(v_paths) then
      raise exception 'INVALID: Each document must be a distinct upload belonging to your account.';
    end if;

    select metadata into o
    from storage.objects
    where bucket_id = 'kyc-documents' and name = v_path;
    if not found then
      raise exception 'INVALID: An upload could not be verified. Upload it again before submitting.';
    end if;

    if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
      raise exception 'INVALID: Uploaded file size could not be verified.';
    end if;

    v_size := (o.metadata->>'size')::bigint;
    if v_size < 1 or v_size > 10485760
       or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
       or (v_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
      raise exception 'INVALID: Use supported images or PDF files, up to 10 MB; the selfie must be an image.';
    end if;

    v_paths := array_append(v_paths, v_path);
    v_types := array_append(v_types, v_type);
  end loop;

  if not ('identity_front' = any(v_types) and 'identity_back' = any(v_types) and 'selfie' = any(v_types)) then
    raise exception 'INVALID: Every role must submit National ID front, National ID back and a selfie.';
  end if;

  if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
    raise exception 'INVALID: Driver applicants must also upload the driving licence.';
  end if;

  if v_role = 'merchant'
     and coalesce(p_details->>'businessType','') <> 'Digital / Online Only'
     and not ('business_document' = any(v_types)) then
    raise exception 'INVALID: Merchant applicants must also upload their business document.';
  end if;

  v_details := p_details - 'idNumber' - 'nationalId' - 'nin' - 'passcode' - 'password';

  select id into v_submission
  from public.kyc_submissions
  where profile_id = v_user
    and target_role::text = v_role
    and status::text = 'draft'
  order by created_at desc, id desc
  limit 1;

  if v_submission is null then
    insert into public.kyc_submissions(
      profile_id, target_role, status, submitted_at, details, review_version
    )
    values (
      v_user, v_role::public.user_role, 'submitted'::public.kyc_status,
      now(), v_details, 0
    )
    returning id into v_submission;
  else
    update public.kyc_submissions
    set status = 'submitted'::public.kyc_status,
        submitted_at = now(),
        details = v_details,
        rejection_reason = null,
        reviewed_at = null,
        reviewer_id = null
    where id = v_submission;
  end if;

  delete from public.kyc_documents where submission_id = v_submission;

  for d in select value from jsonb_array_elements(p_documents) loop
    select (metadata->>'size')::bigint into v_size
    from storage.objects
    where bucket_id = 'kyc-documents' and name = d->>'storage_path';

    insert into public.kyc_documents(
      submission_id, document_type, storage_path, file_name, file_size_bytes
    )
    values (
      v_submission, d->>'document_type', d->>'storage_path',
      left(coalesce(d->>'file_name','Document'), 200), v_size
    );
  end loop;

  update public.profiles
  set first_name = v_first,
      last_name = v_last,
      full_name = concat_ws(' ', v_first, nullif(trim(p_details->>'middleName'), ''), v_last),
      date_of_birth = v_dob,
      nationality = nullif(p_details->>'nationality',''),
      country = coalesce(nullif(p_details->>'country',''), 'Sierra Leone'),
      city = nullif(p_details->>'city',''),
      residential_address = trim(p_details->>'residentialAddress'),
      address = trim(p_details->>'residentialAddress'),
      updated_at = now()
  where id = v_user;

  -- Legacy profile fields represent the active role only; a secondary role
  -- submission must never overwrite an existing active dashboard's KYC data.
  if p.role::text = v_role then
    update public.profiles
    set vehicle_type = case when v_role = 'driver' then nullif(p_details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(p_details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(p_details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(p_details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(p_details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(p_details->>'businessRegNumber','') else tax_id end,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
        kyc_status = 'submitted'::public.kyc_status,
        kyc_rejection_reason = null,
        kyc_reviewed_at = null,
        kyc_reviewed_by = null,
        kyc_review_version = kyc_review_version + 1,
        updated_at = now()
    where id = v_user;
  end if;

  delete from public.matmove_kyc_drafts
  where user_id = v_user and target_role::text = v_role;

  return jsonb_build_object(
    'success', true,
    'role', v_role,
    'kyc_status', 'submitted',
    'kyc_submission_id', v_submission,
    'documents_saved', jsonb_array_length(p_documents)
  );
end;
$function$;

create or replace function public.matmove_review_customer_kyc(
  p_profile uuid,
  p_submission uuid,
  p_expected_version bigint,
  p_decision text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_submission public.kyc_submissions%rowtype;
  d record;
  o record;
  v_role text;
  v_types text[] := array[]::text[];
  v_reason text := btrim(coalesce(p_reason,''));
  v_version bigint;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_decision is null or p_decision not in ('approved','rejected','resubmission_required') then
    raise exception 'INVALID: Choose an approval or rejection decision.';
  end if;

  if p_decision <> 'approved' and (length(v_reason) < 3 or length(v_reason) > 2000) then
    raise exception 'INVALID: Enter a rejection reason between 3 and 2000 characters.';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_profile
  for update;

  if not found or v_profile.role is null
     or v_profile.role not in ('rider','driver','merchant') then
    raise exception 'NOT_FOUND: Customer profile not found.';
  end if;

  select * into v_submission
  from public.kyc_submissions
  where id = p_submission and profile_id = v_profile.id
  for update;

  if not found or v_submission.target_role::text not in ('rider','driver','merchant') then
    raise exception 'CONFLICT: The selected role application could not be found.';
  end if;

  if p_expected_version is null or v_submission.review_version <> p_expected_version then
    raise exception 'CONFLICT: This verification changed. Refresh the review queue.';
  end if;

  if v_submission.status::text not in ('submitted','under_review') then
    raise exception 'CONFLICT: Only a submitted role application can be reviewed.';
  end if;

  v_role := v_submission.target_role::text;

  if p_decision = 'approved' then
    if length(coalesce(v_profile.first_name,'')) < 2
       or length(coalesce(v_profile.last_name,'')) < 2
       or v_profile.date_of_birth is null
       or v_profile.date_of_birth >= current_date then
      raise exception 'INVALID: The customer must submit complete personal information.';
    end if;

    for d in
      select * from public.kyc_documents where submission_id = v_submission.id
    loop
      if left(d.storage_path, length(v_profile.id::text)+1) <> v_profile.id::text||'/'
         or d.storage_path like '%/../%' then
        raise exception 'INVALID: Document ownership could not be verified.';
      end if;

      select metadata into o
      from storage.objects
      where bucket_id = 'kyc-documents' and name = d.storage_path;

      if not found then
        raise exception 'INVALID: A submitted document is missing from storage.';
      end if;

      if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
        raise exception 'INVALID: Document size could not be verified.';
      end if;

      if (o.metadata->>'size')::bigint not between 1 and 10485760
         or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
         or (d.document_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
        raise exception 'INVALID: A submitted document is invalid.';
      end if;
      v_types := array_append(v_types, d.document_type);
    end loop;

    if not (
      'identity_front' = any(v_types)
      and 'identity_back' = any(v_types)
      and 'selfie' = any(v_types)
    ) then
      raise exception 'INVALID: Both sides of the National ID and a selfie are required.';
    end if;

    if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
      raise exception 'INVALID: A driving licence is required for Driver approval.';
    end if;

    if v_role = 'merchant'
       and coalesce(v_submission.details->>'businessType','') <> 'Digital / Online Only'
       and not ('business_document' = any(v_types)) then
      raise exception 'INVALID: A business document is required for Merchant approval.';
    end if;
  end if;

  v_version := v_submission.review_version + 1;

  update public.kyc_submissions
  set status = p_decision::public.kyc_status,
      rejection_reason = case when p_decision = 'approved' then null else v_reason end,
      reviewed_at = now(),
      reviewer_id = auth.uid(),
      review_version = v_version
  where id = v_submission.id;

  insert into public.user_roles(profile_id, role)
  values (v_profile.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  if p_decision = 'approved' then
    perform public.ensure_matmove_wallets(v_profile.id);
  end if;

  if v_profile.role::text = v_role then
    update public.profiles
    set kyc_status = p_decision::public.kyc_status,
        kyc_rejection_reason = case when p_decision = 'approved' then null else v_reason end,
        kyc_reviewed_at = now(),
        kyc_reviewed_by = auth.uid(),
        kyc_review_version = kyc_review_version + 1,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'business_document' order by created_at,id limit 1),
        vehicle_type = case when v_role = 'driver' then nullif(v_submission.details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(v_submission.details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(v_submission.details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(v_submission.details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(v_submission.details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(v_submission.details->>'businessRegNumber','') else tax_id end,
        updated_at = now()
    where id = v_profile.id;
  end if;

  insert into public.matmove_kyc_review_events(
    profile_id, submission_id, reviewer_id, decision, reason, review_version
  )
  values (
    v_profile.id, v_submission.id, auth.uid(), p_decision,
    case when p_decision = 'approved' then null else v_reason end, v_version
  );

  if p_decision = 'approved' then
    delete from public.matmove_kyc_drafts
    where user_id = v_profile.id and target_role::text = v_role;
  end if;

  return jsonb_build_object(
    'success', true,
    'profileId', v_profile.id,
    'submissionId', v_submission.id,
    'targetRole', v_role,
    'status', p_decision,
    'reason', case when p_decision = 'approved' then null else v_reason end,
    'reviewVersion', v_version
  );
end;
$function$;

create or replace function public.matmove_set_active_customer_role(p_role text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role,'')));
  v_status text;
  v_submission uuid;
  v_details jsonb := '{}'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;
  perform public.matmove_customer_me();

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose a valid MatMove role.';
  end if;

  select * into p from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND: Customer account not found.';
  end if;

  if not exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text = v_role
  ) then
    raise exception 'FORBIDDEN: This role is not part of your MatMove account.';
  end if;

  select s.id, s.status::text, s.details
    into v_submission, v_status, v_details
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_role in ('driver','merchant')
     and v_status is distinct from 'approved'
     and not (p.role::text = v_role and p.kyc_status::text = 'approved' and v_submission is null) then
    raise exception 'FORBIDDEN: This role must be approved by MatMove Admin before it can be activated.';
  end if;

  if v_role = p.role::text then
    return public.matmove_customer_me();
  end if;

  update public.profiles
  set role = v_role,
      kyc_status = coalesce(v_status::public.kyc_status, 'not_started'::public.kyc_status),
      kyc_rejection_reason = case when v_status in ('rejected','resubmission_required') then (
        select s.rejection_reason from public.kyc_submissions s where s.id = v_submission
      ) else null end,
      id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
      id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
      selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
      license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
      business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
      vehicle_type = case when v_role = 'driver' then nullif(v_details->>'vehicleType','') else vehicle_type end,
      plate_number = case when v_role = 'driver' then nullif(v_details->>'plateNumber','') else plate_number end,
      driver_license_no = case when v_role = 'driver' then nullif(v_details->>'driverLicenseNumber','') else driver_license_no end,
      business_name = case when v_role = 'merchant' then nullif(v_details->>'businessName','') else business_name end,
      business_type = case when v_role = 'merchant' then nullif(v_details->>'businessType','') else business_type end,
      tax_id = case when v_role = 'merchant' then nullif(v_details->>'businessRegNumber','') else tax_id end,
      updated_at = now()
  where id = p.id;

  perform public.ensure_matmove_wallets(p.id);
  return public.matmove_customer_me();
end;
$function$;

-- Merchant-only catalogue operations must require an approved Merchant application.
create or replace function public.matmove_catalog_is_merchant()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_status text;
begin
  if auth.uid() is null then return false; end if;
  if exists (
    select 1 from public.matmove_staff_access
    where id = auth.uid() and is_active and removed_at is null
  ) then return false; end if;

  select * into v_profile from public.profiles where id = auth.uid();
  if not found or v_profile.role::text <> 'merchant' then return false; end if;

  select s.status::text into v_status
  from public.kyc_submissions s
  where s.profile_id = v_profile.id and s.target_role::text = 'merchant'
  order by s.created_at desc, s.id desc limit 1;

  return coalesce(v_status, v_profile.kyc_status::text) = 'approved';
exception when others then
  return false;
end;
$function$;

-- The role-aware queue is deliberately sourced from submissions, not profiles.role.
create or replace function public.matmove_admin_kyc_queue_page(
  p_status text default 'pending',
  p_role text default 'all',
  p_search text default '',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_limit integer := coalesce(p_limit, 25);
  v_offset integer := coalesce(p_offset, 0);
  v_search text := left(btrim(coalesce(p_search, '')), 120);
  v_total integer := 0;
  v_rows jsonb := '[]'::jsonb;
  v_status_counts jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_status not in ('all','pending','approved','rejected','resubmission_required')
     or p_role not in ('all','rider','driver','merchant')
     or v_limit not between 1 and 100
     or v_offset not between 0 and 100000 then
    raise exception 'INVALID: KYC queue filters are invalid.';
  end if;

  select count(*)::integer into v_total
  from public.kyc_submissions s
  join public.profiles p on p.id = s.profile_id
  where s.target_role::text in ('rider','driver','merchant')
    and s.submitted_at is not null
    and (p_role = 'all' or s.target_role::text = p_role)
    and (
      p_status = 'all'
      or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
    )
    and (
      v_search = ''
      or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
    );

  select coalesce(jsonb_object_agg(counts.status, counts.total), '{}'::jsonb)
  into v_status_counts
  from (
    select
      case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end as status,
      count(*)::integer as total
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    group by case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end
  ) counts;

  select coalesce(
    jsonb_agg(q.row_value order by q.submitted_at desc nulls last, q.submission_id desc),
    '[]'::jsonb
  )
  into v_rows
  from (
    select
      jsonb_build_object(
        'id', s.id,
        'profile_id', p.id,
        'submission_id', s.id,
        'target_role', s.target_role::text,
        'status', case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end,
        'rejection_reason', s.rejection_reason,
        'submitted_at', s.submitted_at,
        'created_at', s.created_at,
        'review_version', s.review_version,
        'details', s.details,
        'profile', to_jsonb(p) - 'passcode'
      ) as row_value,
      s.submitted_at,
      s.id as submission_id
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        p_status = 'all'
        or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
      )
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    order by s.submitted_at desc nulls last, s.id desc
    limit v_limit offset v_offset
  ) q;

  return jsonb_build_object(
    'rows', v_rows,
    'total_count', v_total,
    'status_counts', v_status_counts,
    'has_more', (v_offset + jsonb_array_length(v_rows)) < v_total
  );
end;
$function$;

revoke all on function public.matmove_customer_me() from public, anon;
revoke all on function public.matmove_save_customer_account(text,text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft(text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft() from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb) from public, anon;
revoke all on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) from public, anon;
revoke all on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) from public, anon;
revoke all on function public.matmove_set_active_customer_role(text) from public, anon;
revoke all on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) from public, anon;

grant execute on function public.matmove_customer_me() to authenticated, service_role;
grant execute on function public.matmove_save_customer_account(text,text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft(text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft() to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb) to authenticated, service_role;
grant execute on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) to authenticated, service_role;
grant execute on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) to authenticated, service_role;
grant execute on function public.matmove_set_active_customer_role(text) to authenticated, service_role;
grant execute on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
 then
    v := '+' || v;
  end if;
  if v ~ '^\+[1-9][0-9]{7,14}-- This migration keeps profiles.role as the active dashboard mode for compatibility
-- with the existing ride, merchant, dispatch and wallet functions. user_roles stores
-- the complete requested/assigned role set; kyc_submissions stores approval per role.

begin;

alter table public.kyc_submissions
  add column if not exists details jsonb not null default '{}'::jsonb,
  add column if not exists review_version bigint not null default 0;

alter table public.matmove_kyc_drafts
  add column if not exists target_role public.user_role;

update public.matmove_kyc_drafts d
set target_role = (
  case
    when d.payload->>'ob_role' in ('rider','driver','merchant') then d.payload->>'ob_role'
    when p.role in ('rider','driver','merchant') then p.role
    when p.customer_onboarding_role in ('rider','driver','merchant') then p.customer_onboarding_role
    else 'rider'
  end
)::public.user_role
from public.profiles p
where p.id = d.user_id
  and d.target_role is null;

update public.matmove_kyc_drafts
set target_role = 'rider'::public.user_role
where target_role is null;

alter table public.matmove_kyc_drafts
  alter column target_role set not null;

alter table public.matmove_kyc_drafts
  drop constraint if exists matmove_kyc_drafts_pkey;

alter table public.matmove_kyc_drafts
  add constraint matmove_kyc_drafts_pkey primary key (user_id, target_role);

-- Safe compatibility backfill: only profiles with a valid customer active role
-- and no role memberships at all are backfilled. Conflicting/mixed role records
-- are intentionally left untouched for manual review.
insert into public.user_roles(profile_id, role)
select p.id, p.role::public.user_role
from public.profiles p
where p.role in ('rider','driver','merchant')
  and not exists (
    select 1 from public.user_roles ur where ur.profile_id = p.id
  )
on conflict (profile_id, role) do nothing;

create or replace function public.matmove_customer_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_roles jsonb := '[]'::jsonb;
  v_role_statuses jsonb := '{}'::jsonb;
  v_active_status text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot use the Customer Portal.';
    end if;
  end if;

  select * into p from public.profiles where id = auth.uid();
  if not found then
    return null;
  end if;

  if p.role is not null and p.role not in ('rider','driver','merchant') then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  if exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text not in ('rider','driver','merchant')
  ) then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  select coalesce(
    jsonb_agg(r.role::text order by (r.role::text = p.role::text) desc, r.role::text),
    '[]'::jsonb
  )
  into v_roles
  from public.user_roles r
  where r.profile_id = p.id
    and r.role::text in ('rider','driver','merchant');

  if jsonb_array_length(v_roles) = 0 and p.role in ('rider','driver','merchant') then
    v_roles := jsonb_build_array(p.role::text);
  end if;

  if p.role is null or not (v_roles ? p.role::text) then
    raise exception 'CONFLICT: Your active Customer role needs support review.';
  end if;

  select coalesce(jsonb_object_agg(x.role, x.status), '{}'::jsonb)
  into v_role_statuses
  from (
    select
      r.role::text as role,
      coalesce(
        (
          select s.status::text
          from public.kyc_submissions s
          where s.profile_id = p.id
            and s.target_role::text = r.role::text
          order by s.created_at desc, s.id desc
          limit 1
        ),
        case
          when r.role::text = p.role::text then coalesce(p.kyc_status::text, 'not_started')
          else 'not_started'
        end
      ) as status
    from public.user_roles r
    where r.profile_id = p.id
      and r.role::text in ('rider','driver','merchant')
  ) x;

  if not (v_role_statuses ? p.role::text) then
    v_role_statuses := v_role_statuses || jsonb_build_object(
      p.role::text, coalesce(p.kyc_status::text, 'not_started')
    );
  end if;

  v_active_status := coalesce(v_role_statuses->>p.role::text, p.kyc_status::text, 'not_started');

  return jsonb_build_object(
    'user', jsonb_build_object(
      'id', p.id,
      'email', p.email,
      'phone', coalesce(p.phone, ''),
      'firstName', coalesce(p.first_name, ''),
      'lastName', coalesce(p.last_name, '')
    ),
    'roles', v_roles,
    'activeRole', p.role::text,
    'roleStatuses', v_role_statuses,
    'kycStatus', v_active_status
  );
end;
$function$;

create or replace function public.matmove_save_customer_account(p_role text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  u auth.users%rowtype;
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_phone text;
  v_active_role text;
  v_role_count integer := 0;
  v_existing_phone text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in before completing your account.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot create a Customer account.';
    end if;
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose rider, driver or merchant.';
  end if;

  select * into u from auth.users where id = auth.uid() for update;
  if not found or nullif(u.email, '') is null then
    raise exception 'FORBIDDEN: An authenticated email account is required.';
  end if;

  v_phone := public.matmove_customer_phone(p_phone);
  if v_phone is null then
    raise exception 'INVALID: Enter a valid phone number, for example +232 76 000 000.';
  end if;

  if exists (
    select 1 from public.profiles other
    where other.id <> u.id
      and public.matmove_customer_phone_match(coalesce(nullif(other.phone,''), other.phone_number)) = v_phone
  ) then
    raise exception 'CONFLICT: This phone number is already registered. Sign in to that account or use another number.';
  end if;

  select * into p from public.profiles where id = u.id for update;

  if not found then
    v_active_role := v_role;
    insert into public.profiles(
      id, email, phone, phone_number, role, kyc_status,
      customer_onboarding_role, customer_account_started_at, updated_at
    )
    values (
      u.id, u.email, v_phone, v_phone, v_active_role, 'not_started',
      v_active_role, now(), now()
    );
  else
    if p.role is not null and p.role not in ('rider','driver','merchant') then
      raise exception 'FORBIDDEN: Administrative accounts cannot be converted here.';
    end if;

    if exists (
      select 1 from public.user_roles
      where profile_id = u.id and role::text not in ('rider','driver','merchant')
    ) then
      raise exception 'FORBIDDEN: Administrative roles cannot be changed here.';
    end if;

    select count(*) into v_role_count
    from public.user_roles where profile_id = u.id;

    if nullif(trim(coalesce(p.phone,'')), '') is not null
       or nullif(trim(coalesce(p.phone_number,'')), '') is not null then
      v_existing_phone := public.matmove_customer_phone(coalesce(nullif(p.phone,''), p.phone_number));
      if v_existing_phone is distinct from v_phone then
        raise exception 'LOCKED: Your MatMove phone number is already linked. Contact support to change it.';
      end if;
    end if;

    if p.role in ('rider','driver','merchant') then
      v_active_role := p.role;
    elsif v_role_count = 1 then
      select role::text into v_active_role
      from public.user_roles where profile_id = u.id limit 1;
    elsif v_role_count = 0 then
      v_active_role := v_role;
    else
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    if v_active_role not in ('rider','driver','merchant') then
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    update public.profiles
    set email = coalesce(nullif(email,''), u.email),
        phone = coalesce(nullif(phone,''), v_phone),
        phone_number = coalesce(nullif(phone_number,''), v_phone),
        role = v_active_role,
        customer_onboarding_role = coalesce(customer_onboarding_role, v_active_role),
        customer_account_started_at = coalesce(customer_account_started_at, now()),
        updated_at = now()
    where id = u.id;
  end if;

  -- The active role is always retained. A newly requested role is added; it
  -- never replaces another customer role or changes the active dashboard.
  insert into public.user_roles(profile_id, role)
  values (u.id, v_active_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  insert into public.user_roles(profile_id, role)
  values (u.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  perform public.ensure_matmove_wallets(u.id);

  return public.matmove_customer_me();
end;
$function$;

create or replace function public.matmove_customer_kyc_draft(p_role text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  d public.matmove_kyc_drafts%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_status text;
  v_reason text;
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

  select * into p from public.profiles where id = auth.uid();
  select s.status::text, s.rejection_reason
    into v_status, v_reason
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_status is null and p.role = v_role then
    v_status := coalesce(p.kyc_status::text, 'not_started');
    v_reason := p.kyc_rejection_reason;
  end if;

  select * into d
  from public.matmove_kyc_drafts
  where user_id = p.id and target_role::text = v_role;

  return jsonb_build_object(
    'locked', v_status in ('approved','submitted','under_review'),
    'status', coalesce(v_status, 'not_started'),
    'reason', v_reason,
    'reviewVersion', coalesce(d.version, 0),
    'role', v_role,
    'payload', case when v_status in ('approved','submitted','under_review') then null else coalesce(d.payload, '{}'::jsonb) end,
    'step', coalesce(d.step, 'personal'),
    'version', coalesce(d.version, 0),
    'updatedAt', d.updated_at
  );
end;
$function$;

create or replace function public.matmove_customer_kyc_draft()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_customer_kyc_draft(v_role);
end;
$function$;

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

  v_payload := p_payload || jsonb_build_object('ob_role', v_role);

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

create or replace function public.matmove_save_kyc_draft(p_expected bigint, p_step text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_save_kyc_draft(p_expected, p_step, p_payload, v_role);
end;
$function$;

create or replace function public.matmove_submit_customer_kyc(
  p_role text,
  p_details jsonb,
  p_documents jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user uuid := auth.uid();
  v_role text := lower(trim(coalesce(p_role, '')));
  p public.profiles%rowtype;
  v_submission uuid;
  v_prior_status text;
  d jsonb;
  o record;
  v_types text[] := array[]::text[];
  v_paths text[] := array[]::text[];
  v_path text;
  v_type text;
  v_size bigint;
  v_dob date;
  v_phone text;
  v_first text;
  v_last text;
  v_details jsonb;
begin
  if v_user is null then
    raise exception 'FORBIDDEN: Sign in before submitting KYC.';
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose Rider, Driver or Merchant.';
  end if;

  perform 1 from auth.users where id = v_user for update;
  if jsonb_typeof(p_details) is distinct from 'object'
     or jsonb_typeof(p_documents) is distinct from 'array' then
    raise exception 'INVALID: Personal details and uploaded documents are required.';
  end if;

  v_first := trim(coalesce(p_details->>'firstName',''));
  v_last := trim(coalesce(p_details->>'lastName',''));
  if length(v_first) < 2 or length(v_first) > 100
     or length(v_last) < 2 or length(v_last) > 100 then
    raise exception 'INVALID: Enter your first and last name.';
  end if;

  begin
    v_dob := (p_details->>'dateOfBirth')::date;
  exception when others then
    raise exception 'INVALID: Enter a valid date of birth.';
  end;

  if v_dob is null or v_dob >= current_date or v_dob < date '1900-01-01' then
    raise exception 'INVALID: Enter your actual date of birth.';
  end if;

  if length(trim(coalesce(p_details->>'residentialAddress',''))) < 5 then
    raise exception 'INVALID: Enter your residential address.';
  end if;

  v_phone := public.matmove_customer_phone(p_details->>'phone');
  perform public.matmove_save_customer_account(v_role, v_phone);

  select * into p from public.profiles where id = v_user for update;
  select s.status::text into v_prior_status
  from public.kyc_submissions s
  where s.profile_id = v_user and s.target_role::text = v_role
  order by s.created_at desc, s.id desc limit 1;

  if v_prior_status = 'approved' then
    select id into v_submission
    from public.kyc_submissions
    where profile_id = v_user and target_role::text = v_role and status::text = 'approved'
    order by created_at desc, id desc limit 1;
    return jsonb_build_object(
      'success', true, 'role', v_role, 'kyc_status', 'approved',
      'kyc_submission_id', v_submission, 'already_approved', true
    );
  end if;

  if v_prior_status in ('submitted','under_review') then
    raise exception 'LOCKED: Your % verification is already awaiting Admin review.', v_role;
  end if;

  if jsonb_array_length(p_documents) < 3 or jsonb_array_length(p_documents) > 12 then
    raise exception 'INVALID: Upload both sides of your National ID and a selfie.';
  end if;

  for d in select value from jsonb_array_elements(p_documents) loop
    v_path := d->>'storage_path';
    v_type := d->>'document_type';

    if v_type is null or v_type not in (
      'identity_front','identity_back','drivers_license_front',
      'drivers_license_back','business_document','selfie'
    ) then
      raise exception 'INVALID: Unsupported KYC document type.';
    end if;

    if v_path is null or left(v_path, length(v_user::text)+1) <> v_user::text||'/'
       or v_path like '%/../%' or v_path = any(v_paths) then
      raise exception 'INVALID: Each document must be a distinct upload belonging to your account.';
    end if;

    select metadata into o
    from storage.objects
    where bucket_id = 'kyc-documents' and name = v_path;
    if not found then
      raise exception 'INVALID: An upload could not be verified. Upload it again before submitting.';
    end if;

    if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
      raise exception 'INVALID: Uploaded file size could not be verified.';
    end if;

    v_size := (o.metadata->>'size')::bigint;
    if v_size < 1 or v_size > 10485760
       or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
       or (v_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
      raise exception 'INVALID: Use supported images or PDF files, up to 10 MB; the selfie must be an image.';
    end if;

    v_paths := array_append(v_paths, v_path);
    v_types := array_append(v_types, v_type);
  end loop;

  if not ('identity_front' = any(v_types) and 'identity_back' = any(v_types) and 'selfie' = any(v_types)) then
    raise exception 'INVALID: Every role must submit National ID front, National ID back and a selfie.';
  end if;

  if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
    raise exception 'INVALID: Driver applicants must also upload the driving licence.';
  end if;

  if v_role = 'merchant'
     and coalesce(p_details->>'businessType','') <> 'Digital / Online Only'
     and not ('business_document' = any(v_types)) then
    raise exception 'INVALID: Merchant applicants must also upload their business document.';
  end if;

  v_details := p_details - 'idNumber' - 'nationalId' - 'nin' - 'passcode' - 'password';

  select id into v_submission
  from public.kyc_submissions
  where profile_id = v_user
    and target_role::text = v_role
    and status::text = 'draft'
  order by created_at desc, id desc
  limit 1;

  if v_submission is null then
    insert into public.kyc_submissions(
      profile_id, target_role, status, submitted_at, details, review_version
    )
    values (
      v_user, v_role::public.user_role, 'submitted'::public.kyc_status,
      now(), v_details, 0
    )
    returning id into v_submission;
  else
    update public.kyc_submissions
    set status = 'submitted'::public.kyc_status,
        submitted_at = now(),
        details = v_details,
        rejection_reason = null,
        reviewed_at = null,
        reviewer_id = null
    where id = v_submission;
  end if;

  delete from public.kyc_documents where submission_id = v_submission;

  for d in select value from jsonb_array_elements(p_documents) loop
    select (metadata->>'size')::bigint into v_size
    from storage.objects
    where bucket_id = 'kyc-documents' and name = d->>'storage_path';

    insert into public.kyc_documents(
      submission_id, document_type, storage_path, file_name, file_size_bytes
    )
    values (
      v_submission, d->>'document_type', d->>'storage_path',
      left(coalesce(d->>'file_name','Document'), 200), v_size
    );
  end loop;

  update public.profiles
  set first_name = v_first,
      last_name = v_last,
      full_name = concat_ws(' ', v_first, nullif(trim(p_details->>'middleName'), ''), v_last),
      date_of_birth = v_dob,
      nationality = nullif(p_details->>'nationality',''),
      country = coalesce(nullif(p_details->>'country',''), 'Sierra Leone'),
      city = nullif(p_details->>'city',''),
      residential_address = trim(p_details->>'residentialAddress'),
      address = trim(p_details->>'residentialAddress'),
      updated_at = now()
  where id = v_user;

  -- Legacy profile fields represent the active role only; a secondary role
  -- submission must never overwrite an existing active dashboard's KYC data.
  if p.role::text = v_role then
    update public.profiles
    set vehicle_type = case when v_role = 'driver' then nullif(p_details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(p_details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(p_details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(p_details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(p_details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(p_details->>'businessRegNumber','') else tax_id end,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
        kyc_status = 'submitted'::public.kyc_status,
        kyc_rejection_reason = null,
        kyc_reviewed_at = null,
        kyc_reviewed_by = null,
        kyc_review_version = kyc_review_version + 1,
        updated_at = now()
    where id = v_user;
  end if;

  delete from public.matmove_kyc_drafts
  where user_id = v_user and target_role::text = v_role;

  return jsonb_build_object(
    'success', true,
    'role', v_role,
    'kyc_status', 'submitted',
    'kyc_submission_id', v_submission,
    'documents_saved', jsonb_array_length(p_documents)
  );
end;
$function$;

create or replace function public.matmove_review_customer_kyc(
  p_profile uuid,
  p_submission uuid,
  p_expected_version bigint,
  p_decision text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_submission public.kyc_submissions%rowtype;
  d record;
  o record;
  v_role text;
  v_types text[] := array[]::text[];
  v_reason text := btrim(coalesce(p_reason,''));
  v_version bigint;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_decision is null or p_decision not in ('approved','rejected','resubmission_required') then
    raise exception 'INVALID: Choose an approval or rejection decision.';
  end if;

  if p_decision <> 'approved' and (length(v_reason) < 3 or length(v_reason) > 2000) then
    raise exception 'INVALID: Enter a rejection reason between 3 and 2000 characters.';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_profile
  for update;

  if not found or v_profile.role is null
     or v_profile.role not in ('rider','driver','merchant') then
    raise exception 'NOT_FOUND: Customer profile not found.';
  end if;

  select * into v_submission
  from public.kyc_submissions
  where id = p_submission and profile_id = v_profile.id
  for update;

  if not found or v_submission.target_role::text not in ('rider','driver','merchant') then
    raise exception 'CONFLICT: The selected role application could not be found.';
  end if;

  if p_expected_version is null or v_submission.review_version <> p_expected_version then
    raise exception 'CONFLICT: This verification changed. Refresh the review queue.';
  end if;

  if v_submission.status::text not in ('submitted','under_review') then
    raise exception 'CONFLICT: Only a submitted role application can be reviewed.';
  end if;

  v_role := v_submission.target_role::text;

  if p_decision = 'approved' then
    if length(coalesce(v_profile.first_name,'')) < 2
       or length(coalesce(v_profile.last_name,'')) < 2
       or v_profile.date_of_birth is null
       or v_profile.date_of_birth >= current_date then
      raise exception 'INVALID: The customer must submit complete personal information.';
    end if;

    for d in
      select * from public.kyc_documents where submission_id = v_submission.id
    loop
      if left(d.storage_path, length(v_profile.id::text)+1) <> v_profile.id::text||'/'
         or d.storage_path like '%/../%' then
        raise exception 'INVALID: Document ownership could not be verified.';
      end if;

      select metadata into o
      from storage.objects
      where bucket_id = 'kyc-documents' and name = d.storage_path;

      if not found then
        raise exception 'INVALID: A submitted document is missing from storage.';
      end if;

      if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
        raise exception 'INVALID: Document size could not be verified.';
      end if;

      if (o.metadata->>'size')::bigint not between 1 and 10485760
         or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
         or (d.document_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
        raise exception 'INVALID: A submitted document is invalid.';
      end if;
      v_types := array_append(v_types, d.document_type);
    end loop;

    if not (
      'identity_front' = any(v_types)
      and 'identity_back' = any(v_types)
      and 'selfie' = any(v_types)
    ) then
      raise exception 'INVALID: Both sides of the National ID and a selfie are required.';
    end if;

    if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
      raise exception 'INVALID: A driving licence is required for Driver approval.';
    end if;

    if v_role = 'merchant'
       and coalesce(v_submission.details->>'businessType','') <> 'Digital / Online Only'
       and not ('business_document' = any(v_types)) then
      raise exception 'INVALID: A business document is required for Merchant approval.';
    end if;
  end if;

  v_version := v_submission.review_version + 1;

  update public.kyc_submissions
  set status = p_decision::public.kyc_status,
      rejection_reason = case when p_decision = 'approved' then null else v_reason end,
      reviewed_at = now(),
      reviewer_id = auth.uid(),
      review_version = v_version
  where id = v_submission.id;

  insert into public.user_roles(profile_id, role)
  values (v_profile.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  if p_decision = 'approved' then
    perform public.ensure_matmove_wallets(v_profile.id);
  end if;

  if v_profile.role::text = v_role then
    update public.profiles
    set kyc_status = p_decision::public.kyc_status,
        kyc_rejection_reason = case when p_decision = 'approved' then null else v_reason end,
        kyc_reviewed_at = now(),
        kyc_reviewed_by = auth.uid(),
        kyc_review_version = kyc_review_version + 1,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'business_document' order by created_at,id limit 1),
        vehicle_type = case when v_role = 'driver' then nullif(v_submission.details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(v_submission.details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(v_submission.details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(v_submission.details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(v_submission.details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(v_submission.details->>'businessRegNumber','') else tax_id end,
        updated_at = now()
    where id = v_profile.id;
  end if;

  insert into public.matmove_kyc_review_events(
    profile_id, submission_id, reviewer_id, decision, reason, review_version
  )
  values (
    v_profile.id, v_submission.id, auth.uid(), p_decision,
    case when p_decision = 'approved' then null else v_reason end, v_version
  );

  if p_decision = 'approved' then
    delete from public.matmove_kyc_drafts
    where user_id = v_profile.id and target_role::text = v_role;
  end if;

  return jsonb_build_object(
    'success', true,
    'profileId', v_profile.id,
    'submissionId', v_submission.id,
    'targetRole', v_role,
    'status', p_decision,
    'reason', case when p_decision = 'approved' then null else v_reason end,
    'reviewVersion', v_version
  );
end;
$function$;

create or replace function public.matmove_set_active_customer_role(p_role text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role,'')));
  v_status text;
  v_submission uuid;
  v_details jsonb := '{}'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;
  perform public.matmove_customer_me();

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose a valid MatMove role.';
  end if;

  select * into p from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND: Customer account not found.';
  end if;

  if not exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text = v_role
  ) then
    raise exception 'FORBIDDEN: This role is not part of your MatMove account.';
  end if;

  select s.id, s.status::text, s.details
    into v_submission, v_status, v_details
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_role in ('driver','merchant')
     and v_status is distinct from 'approved'
     and not (p.role::text = v_role and p.kyc_status::text = 'approved' and v_submission is null) then
    raise exception 'FORBIDDEN: This role must be approved by MatMove Admin before it can be activated.';
  end if;

  if v_role = p.role::text then
    return public.matmove_customer_me();
  end if;

  update public.profiles
  set role = v_role,
      kyc_status = coalesce(v_status::public.kyc_status, 'not_started'::public.kyc_status),
      kyc_rejection_reason = case when v_status in ('rejected','resubmission_required') then (
        select s.rejection_reason from public.kyc_submissions s where s.id = v_submission
      ) else null end,
      id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
      id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
      selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
      license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
      business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
      vehicle_type = case when v_role = 'driver' then nullif(v_details->>'vehicleType','') else vehicle_type end,
      plate_number = case when v_role = 'driver' then nullif(v_details->>'plateNumber','') else plate_number end,
      driver_license_no = case when v_role = 'driver' then nullif(v_details->>'driverLicenseNumber','') else driver_license_no end,
      business_name = case when v_role = 'merchant' then nullif(v_details->>'businessName','') else business_name end,
      business_type = case when v_role = 'merchant' then nullif(v_details->>'businessType','') else business_type end,
      tax_id = case when v_role = 'merchant' then nullif(v_details->>'businessRegNumber','') else tax_id end,
      updated_at = now()
  where id = p.id;

  perform public.ensure_matmove_wallets(p.id);
  return public.matmove_customer_me();
end;
$function$;

-- Merchant-only catalogue operations must require an approved Merchant application.
create or replace function public.matmove_catalog_is_merchant()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_status text;
begin
  if auth.uid() is null then return false; end if;
  if exists (
    select 1 from public.matmove_staff_access
    where id = auth.uid() and is_active and removed_at is null
  ) then return false; end if;

  select * into v_profile from public.profiles where id = auth.uid();
  if not found or v_profile.role::text <> 'merchant' then return false; end if;

  select s.status::text into v_status
  from public.kyc_submissions s
  where s.profile_id = v_profile.id and s.target_role::text = 'merchant'
  order by s.created_at desc, s.id desc limit 1;

  return coalesce(v_status, v_profile.kyc_status::text) = 'approved';
exception when others then
  return false;
end;
$function$;

-- The role-aware queue is deliberately sourced from submissions, not profiles.role.
create or replace function public.matmove_admin_kyc_queue_page(
  p_status text default 'pending',
  p_role text default 'all',
  p_search text default '',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_limit integer := coalesce(p_limit, 25);
  v_offset integer := coalesce(p_offset, 0);
  v_search text := left(btrim(coalesce(p_search, '')), 120);
  v_total integer := 0;
  v_rows jsonb := '[]'::jsonb;
  v_status_counts jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_status not in ('all','pending','approved','rejected','resubmission_required')
     or p_role not in ('all','rider','driver','merchant')
     or v_limit not between 1 and 100
     or v_offset not between 0 and 100000 then
    raise exception 'INVALID: KYC queue filters are invalid.';
  end if;

  select count(*)::integer into v_total
  from public.kyc_submissions s
  join public.profiles p on p.id = s.profile_id
  where s.target_role::text in ('rider','driver','merchant')
    and s.submitted_at is not null
    and (p_role = 'all' or s.target_role::text = p_role)
    and (
      p_status = 'all'
      or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
    )
    and (
      v_search = ''
      or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
    );

  select coalesce(jsonb_object_agg(counts.status, counts.total), '{}'::jsonb)
  into v_status_counts
  from (
    select
      case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end as status,
      count(*)::integer as total
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    group by case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end
  ) counts;

  select coalesce(
    jsonb_agg(q.row_value order by q.submitted_at desc nulls last, q.submission_id desc),
    '[]'::jsonb
  )
  into v_rows
  from (
    select
      jsonb_build_object(
        'id', s.id,
        'profile_id', p.id,
        'submission_id', s.id,
        'target_role', s.target_role::text,
        'status', case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end,
        'rejection_reason', s.rejection_reason,
        'submitted_at', s.submitted_at,
        'created_at', s.created_at,
        'review_version', s.review_version,
        'details', s.details,
        'profile', to_jsonb(p) - 'passcode'
      ) as row_value,
      s.submitted_at,
      s.id as submission_id
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        p_status = 'all'
        or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
      )
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    order by s.submitted_at desc nulls last, s.id desc
    limit v_limit offset v_offset
  ) q;

  return jsonb_build_object(
    'rows', v_rows,
    'total_count', v_total,
    'status_counts', v_status_counts,
    'has_more', (v_offset + jsonb_array_length(v_rows)) < v_total
  );
end;
$function$;

revoke all on function public.matmove_customer_me() from public, anon;
revoke all on function public.matmove_save_customer_account(text,text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft(text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft() from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb) from public, anon;
revoke all on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) from public, anon;
revoke all on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) from public, anon;
revoke all on function public.matmove_set_active_customer_role(text) from public, anon;
revoke all on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) from public, anon;

grant execute on function public.matmove_customer_me() to authenticated, service_role;
grant execute on function public.matmove_save_customer_account(text,text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft(text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft() to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb) to authenticated, service_role;
grant execute on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) to authenticated, service_role;
grant execute on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) to authenticated, service_role;
grant execute on function public.matmove_set_active_customer_role(text) to authenticated, service_role;
grant execute on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

     and (v not like '+232%' or v ~ '^\+232[0-9]{8}-- This migration keeps profiles.role as the active dashboard mode for compatibility
-- with the existing ride, merchant, dispatch and wallet functions. user_roles stores
-- the complete requested/assigned role set; kyc_submissions stores approval per role.

begin;

alter table public.kyc_submissions
  add column if not exists details jsonb not null default '{}'::jsonb,
  add column if not exists review_version bigint not null default 0;

alter table public.matmove_kyc_drafts
  add column if not exists target_role public.user_role;

update public.matmove_kyc_drafts d
set target_role = (
  case
    when d.payload->>'ob_role' in ('rider','driver','merchant') then d.payload->>'ob_role'
    when p.role in ('rider','driver','merchant') then p.role
    when p.customer_onboarding_role in ('rider','driver','merchant') then p.customer_onboarding_role
    else 'rider'
  end
)::public.user_role
from public.profiles p
where p.id = d.user_id
  and d.target_role is null;

update public.matmove_kyc_drafts
set target_role = 'rider'::public.user_role
where target_role is null;

alter table public.matmove_kyc_drafts
  alter column target_role set not null;

alter table public.matmove_kyc_drafts
  drop constraint if exists matmove_kyc_drafts_pkey;

alter table public.matmove_kyc_drafts
  add constraint matmove_kyc_drafts_pkey primary key (user_id, target_role);

-- Safe compatibility backfill: only profiles with a valid customer active role
-- and no role memberships at all are backfilled. Conflicting/mixed role records
-- are intentionally left untouched for manual review.
insert into public.user_roles(profile_id, role)
select p.id, p.role::public.user_role
from public.profiles p
where p.role in ('rider','driver','merchant')
  and not exists (
    select 1 from public.user_roles ur where ur.profile_id = p.id
  )
on conflict (profile_id, role) do nothing;

create or replace function public.matmove_customer_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_roles jsonb := '[]'::jsonb;
  v_role_statuses jsonb := '{}'::jsonb;
  v_active_status text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot use the Customer Portal.';
    end if;
  end if;

  select * into p from public.profiles where id = auth.uid();
  if not found then
    return null;
  end if;

  if p.role is not null and p.role not in ('rider','driver','merchant') then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  if exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text not in ('rider','driver','merchant')
  ) then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  select coalesce(
    jsonb_agg(r.role::text order by (r.role::text = p.role::text) desc, r.role::text),
    '[]'::jsonb
  )
  into v_roles
  from public.user_roles r
  where r.profile_id = p.id
    and r.role::text in ('rider','driver','merchant');

  if jsonb_array_length(v_roles) = 0 and p.role in ('rider','driver','merchant') then
    v_roles := jsonb_build_array(p.role::text);
  end if;

  if p.role is null or not (v_roles ? p.role::text) then
    raise exception 'CONFLICT: Your active Customer role needs support review.';
  end if;

  select coalesce(jsonb_object_agg(x.role, x.status), '{}'::jsonb)
  into v_role_statuses
  from (
    select
      r.role::text as role,
      coalesce(
        (
          select s.status::text
          from public.kyc_submissions s
          where s.profile_id = p.id
            and s.target_role::text = r.role::text
          order by s.created_at desc, s.id desc
          limit 1
        ),
        case
          when r.role::text = p.role::text then coalesce(p.kyc_status::text, 'not_started')
          else 'not_started'
        end
      ) as status
    from public.user_roles r
    where r.profile_id = p.id
      and r.role::text in ('rider','driver','merchant')
  ) x;

  if not (v_role_statuses ? p.role::text) then
    v_role_statuses := v_role_statuses || jsonb_build_object(
      p.role::text, coalesce(p.kyc_status::text, 'not_started')
    );
  end if;

  v_active_status := coalesce(v_role_statuses->>p.role::text, p.kyc_status::text, 'not_started');

  return jsonb_build_object(
    'user', jsonb_build_object(
      'id', p.id,
      'email', p.email,
      'phone', coalesce(p.phone, ''),
      'firstName', coalesce(p.first_name, ''),
      'lastName', coalesce(p.last_name, '')
    ),
    'roles', v_roles,
    'activeRole', p.role::text,
    'roleStatuses', v_role_statuses,
    'kycStatus', v_active_status
  );
end;
$function$;

create or replace function public.matmove_save_customer_account(p_role text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  u auth.users%rowtype;
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_phone text;
  v_active_role text;
  v_role_count integer := 0;
  v_existing_phone text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in before completing your account.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot create a Customer account.';
    end if;
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose rider, driver or merchant.';
  end if;

  select * into u from auth.users where id = auth.uid() for update;
  if not found or nullif(u.email, '') is null then
    raise exception 'FORBIDDEN: An authenticated email account is required.';
  end if;

  v_phone := public.matmove_customer_phone(p_phone);
  if v_phone is null then
    raise exception 'INVALID: Enter a valid phone number, for example +232 76 000 000.';
  end if;

  if exists (
    select 1 from public.profiles other
    where other.id <> u.id
      and public.matmove_customer_phone_match(coalesce(nullif(other.phone,''), other.phone_number)) = v_phone
  ) then
    raise exception 'CONFLICT: This phone number is already registered. Sign in to that account or use another number.';
  end if;

  select * into p from public.profiles where id = u.id for update;

  if not found then
    v_active_role := v_role;
    insert into public.profiles(
      id, email, phone, phone_number, role, kyc_status,
      customer_onboarding_role, customer_account_started_at, updated_at
    )
    values (
      u.id, u.email, v_phone, v_phone, v_active_role, 'not_started',
      v_active_role, now(), now()
    );
  else
    if p.role is not null and p.role not in ('rider','driver','merchant') then
      raise exception 'FORBIDDEN: Administrative accounts cannot be converted here.';
    end if;

    if exists (
      select 1 from public.user_roles
      where profile_id = u.id and role::text not in ('rider','driver','merchant')
    ) then
      raise exception 'FORBIDDEN: Administrative roles cannot be changed here.';
    end if;

    select count(*) into v_role_count
    from public.user_roles where profile_id = u.id;

    if nullif(trim(coalesce(p.phone,'')), '') is not null
       or nullif(trim(coalesce(p.phone_number,'')), '') is not null then
      v_existing_phone := public.matmove_customer_phone(coalesce(nullif(p.phone,''), p.phone_number));
      if v_existing_phone is distinct from v_phone then
        raise exception 'LOCKED: Your MatMove phone number is already linked. Contact support to change it.';
      end if;
    end if;

    if p.role in ('rider','driver','merchant') then
      v_active_role := p.role;
    elsif v_role_count = 1 then
      select role::text into v_active_role
      from public.user_roles where profile_id = u.id limit 1;
    elsif v_role_count = 0 then
      v_active_role := v_role;
    else
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    if v_active_role not in ('rider','driver','merchant') then
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    update public.profiles
    set email = coalesce(nullif(email,''), u.email),
        phone = coalesce(nullif(phone,''), v_phone),
        phone_number = coalesce(nullif(phone_number,''), v_phone),
        role = v_active_role,
        customer_onboarding_role = coalesce(customer_onboarding_role, v_active_role),
        customer_account_started_at = coalesce(customer_account_started_at, now()),
        updated_at = now()
    where id = u.id;
  end if;

  -- The active role is always retained. A newly requested role is added; it
  -- never replaces another customer role or changes the active dashboard.
  insert into public.user_roles(profile_id, role)
  values (u.id, v_active_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  insert into public.user_roles(profile_id, role)
  values (u.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  perform public.ensure_matmove_wallets(u.id);

  return public.matmove_customer_me();
end;
$function$;

create or replace function public.matmove_customer_kyc_draft(p_role text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  d public.matmove_kyc_drafts%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_status text;
  v_reason text;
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

  select * into p from public.profiles where id = auth.uid();
  select s.status::text, s.rejection_reason
    into v_status, v_reason
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_status is null and p.role = v_role then
    v_status := coalesce(p.kyc_status::text, 'not_started');
    v_reason := p.kyc_rejection_reason;
  end if;

  select * into d
  from public.matmove_kyc_drafts
  where user_id = p.id and target_role::text = v_role;

  return jsonb_build_object(
    'locked', v_status in ('approved','submitted','under_review'),
    'status', coalesce(v_status, 'not_started'),
    'reason', v_reason,
    'reviewVersion', coalesce(d.version, 0),
    'role', v_role,
    'payload', case when v_status in ('approved','submitted','under_review') then null else coalesce(d.payload, '{}'::jsonb) end,
    'step', coalesce(d.step, 'personal'),
    'version', coalesce(d.version, 0),
    'updatedAt', d.updated_at
  );
end;
$function$;

create or replace function public.matmove_customer_kyc_draft()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_customer_kyc_draft(v_role);
end;
$function$;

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

  v_payload := p_payload || jsonb_build_object('ob_role', v_role);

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

create or replace function public.matmove_save_kyc_draft(p_expected bigint, p_step text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_save_kyc_draft(p_expected, p_step, p_payload, v_role);
end;
$function$;

create or replace function public.matmove_submit_customer_kyc(
  p_role text,
  p_details jsonb,
  p_documents jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user uuid := auth.uid();
  v_role text := lower(trim(coalesce(p_role, '')));
  p public.profiles%rowtype;
  v_submission uuid;
  v_prior_status text;
  d jsonb;
  o record;
  v_types text[] := array[]::text[];
  v_paths text[] := array[]::text[];
  v_path text;
  v_type text;
  v_size bigint;
  v_dob date;
  v_phone text;
  v_first text;
  v_last text;
  v_details jsonb;
begin
  if v_user is null then
    raise exception 'FORBIDDEN: Sign in before submitting KYC.';
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose Rider, Driver or Merchant.';
  end if;

  perform 1 from auth.users where id = v_user for update;
  if jsonb_typeof(p_details) is distinct from 'object'
     or jsonb_typeof(p_documents) is distinct from 'array' then
    raise exception 'INVALID: Personal details and uploaded documents are required.';
  end if;

  v_first := trim(coalesce(p_details->>'firstName',''));
  v_last := trim(coalesce(p_details->>'lastName',''));
  if length(v_first) < 2 or length(v_first) > 100
     or length(v_last) < 2 or length(v_last) > 100 then
    raise exception 'INVALID: Enter your first and last name.';
  end if;

  begin
    v_dob := (p_details->>'dateOfBirth')::date;
  exception when others then
    raise exception 'INVALID: Enter a valid date of birth.';
  end;

  if v_dob is null or v_dob >= current_date or v_dob < date '1900-01-01' then
    raise exception 'INVALID: Enter your actual date of birth.';
  end if;

  if length(trim(coalesce(p_details->>'residentialAddress',''))) < 5 then
    raise exception 'INVALID: Enter your residential address.';
  end if;

  v_phone := public.matmove_customer_phone(p_details->>'phone');
  perform public.matmove_save_customer_account(v_role, v_phone);

  select * into p from public.profiles where id = v_user for update;
  select s.status::text into v_prior_status
  from public.kyc_submissions s
  where s.profile_id = v_user and s.target_role::text = v_role
  order by s.created_at desc, s.id desc limit 1;

  if v_prior_status = 'approved' then
    select id into v_submission
    from public.kyc_submissions
    where profile_id = v_user and target_role::text = v_role and status::text = 'approved'
    order by created_at desc, id desc limit 1;
    return jsonb_build_object(
      'success', true, 'role', v_role, 'kyc_status', 'approved',
      'kyc_submission_id', v_submission, 'already_approved', true
    );
  end if;

  if v_prior_status in ('submitted','under_review') then
    raise exception 'LOCKED: Your % verification is already awaiting Admin review.', v_role;
  end if;

  if jsonb_array_length(p_documents) < 3 or jsonb_array_length(p_documents) > 12 then
    raise exception 'INVALID: Upload both sides of your National ID and a selfie.';
  end if;

  for d in select value from jsonb_array_elements(p_documents) loop
    v_path := d->>'storage_path';
    v_type := d->>'document_type';

    if v_type is null or v_type not in (
      'identity_front','identity_back','drivers_license_front',
      'drivers_license_back','business_document','selfie'
    ) then
      raise exception 'INVALID: Unsupported KYC document type.';
    end if;

    if v_path is null or left(v_path, length(v_user::text)+1) <> v_user::text||'/'
       or v_path like '%/../%' or v_path = any(v_paths) then
      raise exception 'INVALID: Each document must be a distinct upload belonging to your account.';
    end if;

    select metadata into o
    from storage.objects
    where bucket_id = 'kyc-documents' and name = v_path;
    if not found then
      raise exception 'INVALID: An upload could not be verified. Upload it again before submitting.';
    end if;

    if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
      raise exception 'INVALID: Uploaded file size could not be verified.';
    end if;

    v_size := (o.metadata->>'size')::bigint;
    if v_size < 1 or v_size > 10485760
       or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
       or (v_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
      raise exception 'INVALID: Use supported images or PDF files, up to 10 MB; the selfie must be an image.';
    end if;

    v_paths := array_append(v_paths, v_path);
    v_types := array_append(v_types, v_type);
  end loop;

  if not ('identity_front' = any(v_types) and 'identity_back' = any(v_types) and 'selfie' = any(v_types)) then
    raise exception 'INVALID: Every role must submit National ID front, National ID back and a selfie.';
  end if;

  if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
    raise exception 'INVALID: Driver applicants must also upload the driving licence.';
  end if;

  if v_role = 'merchant'
     and coalesce(p_details->>'businessType','') <> 'Digital / Online Only'
     and not ('business_document' = any(v_types)) then
    raise exception 'INVALID: Merchant applicants must also upload their business document.';
  end if;

  v_details := p_details - 'idNumber' - 'nationalId' - 'nin' - 'passcode' - 'password';

  select id into v_submission
  from public.kyc_submissions
  where profile_id = v_user
    and target_role::text = v_role
    and status::text = 'draft'
  order by created_at desc, id desc
  limit 1;

  if v_submission is null then
    insert into public.kyc_submissions(
      profile_id, target_role, status, submitted_at, details, review_version
    )
    values (
      v_user, v_role::public.user_role, 'submitted'::public.kyc_status,
      now(), v_details, 0
    )
    returning id into v_submission;
  else
    update public.kyc_submissions
    set status = 'submitted'::public.kyc_status,
        submitted_at = now(),
        details = v_details,
        rejection_reason = null,
        reviewed_at = null,
        reviewer_id = null
    where id = v_submission;
  end if;

  delete from public.kyc_documents where submission_id = v_submission;

  for d in select value from jsonb_array_elements(p_documents) loop
    select (metadata->>'size')::bigint into v_size
    from storage.objects
    where bucket_id = 'kyc-documents' and name = d->>'storage_path';

    insert into public.kyc_documents(
      submission_id, document_type, storage_path, file_name, file_size_bytes
    )
    values (
      v_submission, d->>'document_type', d->>'storage_path',
      left(coalesce(d->>'file_name','Document'), 200), v_size
    );
  end loop;

  update public.profiles
  set first_name = v_first,
      last_name = v_last,
      full_name = concat_ws(' ', v_first, nullif(trim(p_details->>'middleName'), ''), v_last),
      date_of_birth = v_dob,
      nationality = nullif(p_details->>'nationality',''),
      country = coalesce(nullif(p_details->>'country',''), 'Sierra Leone'),
      city = nullif(p_details->>'city',''),
      residential_address = trim(p_details->>'residentialAddress'),
      address = trim(p_details->>'residentialAddress'),
      updated_at = now()
  where id = v_user;

  -- Legacy profile fields represent the active role only; a secondary role
  -- submission must never overwrite an existing active dashboard's KYC data.
  if p.role::text = v_role then
    update public.profiles
    set vehicle_type = case when v_role = 'driver' then nullif(p_details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(p_details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(p_details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(p_details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(p_details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(p_details->>'businessRegNumber','') else tax_id end,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
        kyc_status = 'submitted'::public.kyc_status,
        kyc_rejection_reason = null,
        kyc_reviewed_at = null,
        kyc_reviewed_by = null,
        kyc_review_version = kyc_review_version + 1,
        updated_at = now()
    where id = v_user;
  end if;

  delete from public.matmove_kyc_drafts
  where user_id = v_user and target_role::text = v_role;

  return jsonb_build_object(
    'success', true,
    'role', v_role,
    'kyc_status', 'submitted',
    'kyc_submission_id', v_submission,
    'documents_saved', jsonb_array_length(p_documents)
  );
end;
$function$;

create or replace function public.matmove_review_customer_kyc(
  p_profile uuid,
  p_submission uuid,
  p_expected_version bigint,
  p_decision text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_submission public.kyc_submissions%rowtype;
  d record;
  o record;
  v_role text;
  v_types text[] := array[]::text[];
  v_reason text := btrim(coalesce(p_reason,''));
  v_version bigint;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_decision is null or p_decision not in ('approved','rejected','resubmission_required') then
    raise exception 'INVALID: Choose an approval or rejection decision.';
  end if;

  if p_decision <> 'approved' and (length(v_reason) < 3 or length(v_reason) > 2000) then
    raise exception 'INVALID: Enter a rejection reason between 3 and 2000 characters.';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_profile
  for update;

  if not found or v_profile.role is null
     or v_profile.role not in ('rider','driver','merchant') then
    raise exception 'NOT_FOUND: Customer profile not found.';
  end if;

  select * into v_submission
  from public.kyc_submissions
  where id = p_submission and profile_id = v_profile.id
  for update;

  if not found or v_submission.target_role::text not in ('rider','driver','merchant') then
    raise exception 'CONFLICT: The selected role application could not be found.';
  end if;

  if p_expected_version is null or v_submission.review_version <> p_expected_version then
    raise exception 'CONFLICT: This verification changed. Refresh the review queue.';
  end if;

  if v_submission.status::text not in ('submitted','under_review') then
    raise exception 'CONFLICT: Only a submitted role application can be reviewed.';
  end if;

  v_role := v_submission.target_role::text;

  if p_decision = 'approved' then
    if length(coalesce(v_profile.first_name,'')) < 2
       or length(coalesce(v_profile.last_name,'')) < 2
       or v_profile.date_of_birth is null
       or v_profile.date_of_birth >= current_date then
      raise exception 'INVALID: The customer must submit complete personal information.';
    end if;

    for d in
      select * from public.kyc_documents where submission_id = v_submission.id
    loop
      if left(d.storage_path, length(v_profile.id::text)+1) <> v_profile.id::text||'/'
         or d.storage_path like '%/../%' then
        raise exception 'INVALID: Document ownership could not be verified.';
      end if;

      select metadata into o
      from storage.objects
      where bucket_id = 'kyc-documents' and name = d.storage_path;

      if not found then
        raise exception 'INVALID: A submitted document is missing from storage.';
      end if;

      if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
        raise exception 'INVALID: Document size could not be verified.';
      end if;

      if (o.metadata->>'size')::bigint not between 1 and 10485760
         or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
         or (d.document_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
        raise exception 'INVALID: A submitted document is invalid.';
      end if;
      v_types := array_append(v_types, d.document_type);
    end loop;

    if not (
      'identity_front' = any(v_types)
      and 'identity_back' = any(v_types)
      and 'selfie' = any(v_types)
    ) then
      raise exception 'INVALID: Both sides of the National ID and a selfie are required.';
    end if;

    if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
      raise exception 'INVALID: A driving licence is required for Driver approval.';
    end if;

    if v_role = 'merchant'
       and coalesce(v_submission.details->>'businessType','') <> 'Digital / Online Only'
       and not ('business_document' = any(v_types)) then
      raise exception 'INVALID: A business document is required for Merchant approval.';
    end if;
  end if;

  v_version := v_submission.review_version + 1;

  update public.kyc_submissions
  set status = p_decision::public.kyc_status,
      rejection_reason = case when p_decision = 'approved' then null else v_reason end,
      reviewed_at = now(),
      reviewer_id = auth.uid(),
      review_version = v_version
  where id = v_submission.id;

  insert into public.user_roles(profile_id, role)
  values (v_profile.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  if p_decision = 'approved' then
    perform public.ensure_matmove_wallets(v_profile.id);
  end if;

  if v_profile.role::text = v_role then
    update public.profiles
    set kyc_status = p_decision::public.kyc_status,
        kyc_rejection_reason = case when p_decision = 'approved' then null else v_reason end,
        kyc_reviewed_at = now(),
        kyc_reviewed_by = auth.uid(),
        kyc_review_version = kyc_review_version + 1,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'business_document' order by created_at,id limit 1),
        vehicle_type = case when v_role = 'driver' then nullif(v_submission.details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(v_submission.details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(v_submission.details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(v_submission.details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(v_submission.details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(v_submission.details->>'businessRegNumber','') else tax_id end,
        updated_at = now()
    where id = v_profile.id;
  end if;

  insert into public.matmove_kyc_review_events(
    profile_id, submission_id, reviewer_id, decision, reason, review_version
  )
  values (
    v_profile.id, v_submission.id, auth.uid(), p_decision,
    case when p_decision = 'approved' then null else v_reason end, v_version
  );

  if p_decision = 'approved' then
    delete from public.matmove_kyc_drafts
    where user_id = v_profile.id and target_role::text = v_role;
  end if;

  return jsonb_build_object(
    'success', true,
    'profileId', v_profile.id,
    'submissionId', v_submission.id,
    'targetRole', v_role,
    'status', p_decision,
    'reason', case when p_decision = 'approved' then null else v_reason end,
    'reviewVersion', v_version
  );
end;
$function$;

create or replace function public.matmove_set_active_customer_role(p_role text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role,'')));
  v_status text;
  v_submission uuid;
  v_details jsonb := '{}'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;
  perform public.matmove_customer_me();

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose a valid MatMove role.';
  end if;

  select * into p from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND: Customer account not found.';
  end if;

  if not exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text = v_role
  ) then
    raise exception 'FORBIDDEN: This role is not part of your MatMove account.';
  end if;

  select s.id, s.status::text, s.details
    into v_submission, v_status, v_details
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_role in ('driver','merchant')
     and v_status is distinct from 'approved'
     and not (p.role::text = v_role and p.kyc_status::text = 'approved' and v_submission is null) then
    raise exception 'FORBIDDEN: This role must be approved by MatMove Admin before it can be activated.';
  end if;

  if v_role = p.role::text then
    return public.matmove_customer_me();
  end if;

  update public.profiles
  set role = v_role,
      kyc_status = coalesce(v_status::public.kyc_status, 'not_started'::public.kyc_status),
      kyc_rejection_reason = case when v_status in ('rejected','resubmission_required') then (
        select s.rejection_reason from public.kyc_submissions s where s.id = v_submission
      ) else null end,
      id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
      id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
      selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
      license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
      business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
      vehicle_type = case when v_role = 'driver' then nullif(v_details->>'vehicleType','') else vehicle_type end,
      plate_number = case when v_role = 'driver' then nullif(v_details->>'plateNumber','') else plate_number end,
      driver_license_no = case when v_role = 'driver' then nullif(v_details->>'driverLicenseNumber','') else driver_license_no end,
      business_name = case when v_role = 'merchant' then nullif(v_details->>'businessName','') else business_name end,
      business_type = case when v_role = 'merchant' then nullif(v_details->>'businessType','') else business_type end,
      tax_id = case when v_role = 'merchant' then nullif(v_details->>'businessRegNumber','') else tax_id end,
      updated_at = now()
  where id = p.id;

  perform public.ensure_matmove_wallets(p.id);
  return public.matmove_customer_me();
end;
$function$;

-- Merchant-only catalogue operations must require an approved Merchant application.
create or replace function public.matmove_catalog_is_merchant()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_status text;
begin
  if auth.uid() is null then return false; end if;
  if exists (
    select 1 from public.matmove_staff_access
    where id = auth.uid() and is_active and removed_at is null
  ) then return false; end if;

  select * into v_profile from public.profiles where id = auth.uid();
  if not found or v_profile.role::text <> 'merchant' then return false; end if;

  select s.status::text into v_status
  from public.kyc_submissions s
  where s.profile_id = v_profile.id and s.target_role::text = 'merchant'
  order by s.created_at desc, s.id desc limit 1;

  return coalesce(v_status, v_profile.kyc_status::text) = 'approved';
exception when others then
  return false;
end;
$function$;

-- The role-aware queue is deliberately sourced from submissions, not profiles.role.
create or replace function public.matmove_admin_kyc_queue_page(
  p_status text default 'pending',
  p_role text default 'all',
  p_search text default '',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_limit integer := coalesce(p_limit, 25);
  v_offset integer := coalesce(p_offset, 0);
  v_search text := left(btrim(coalesce(p_search, '')), 120);
  v_total integer := 0;
  v_rows jsonb := '[]'::jsonb;
  v_status_counts jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_status not in ('all','pending','approved','rejected','resubmission_required')
     or p_role not in ('all','rider','driver','merchant')
     or v_limit not between 1 and 100
     or v_offset not between 0 and 100000 then
    raise exception 'INVALID: KYC queue filters are invalid.';
  end if;

  select count(*)::integer into v_total
  from public.kyc_submissions s
  join public.profiles p on p.id = s.profile_id
  where s.target_role::text in ('rider','driver','merchant')
    and s.submitted_at is not null
    and (p_role = 'all' or s.target_role::text = p_role)
    and (
      p_status = 'all'
      or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
    )
    and (
      v_search = ''
      or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
    );

  select coalesce(jsonb_object_agg(counts.status, counts.total), '{}'::jsonb)
  into v_status_counts
  from (
    select
      case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end as status,
      count(*)::integer as total
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    group by case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end
  ) counts;

  select coalesce(
    jsonb_agg(q.row_value order by q.submitted_at desc nulls last, q.submission_id desc),
    '[]'::jsonb
  )
  into v_rows
  from (
    select
      jsonb_build_object(
        'id', s.id,
        'profile_id', p.id,
        'submission_id', s.id,
        'target_role', s.target_role::text,
        'status', case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end,
        'rejection_reason', s.rejection_reason,
        'submitted_at', s.submitted_at,
        'created_at', s.created_at,
        'review_version', s.review_version,
        'details', s.details,
        'profile', to_jsonb(p) - 'passcode'
      ) as row_value,
      s.submitted_at,
      s.id as submission_id
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        p_status = 'all'
        or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
      )
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    order by s.submitted_at desc nulls last, s.id desc
    limit v_limit offset v_offset
  ) q;

  return jsonb_build_object(
    'rows', v_rows,
    'total_count', v_total,
    'status_counts', v_status_counts,
    'has_more', (v_offset + jsonb_array_length(v_rows)) < v_total
  );
end;
$function$;

revoke all on function public.matmove_customer_me() from public, anon;
revoke all on function public.matmove_save_customer_account(text,text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft(text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft() from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb) from public, anon;
revoke all on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) from public, anon;
revoke all on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) from public, anon;
revoke all on function public.matmove_set_active_customer_role(text) from public, anon;
revoke all on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) from public, anon;

grant execute on function public.matmove_customer_me() to authenticated, service_role;
grant execute on function public.matmove_save_customer_account(text,text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft(text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft() to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb) to authenticated, service_role;
grant execute on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) to authenticated, service_role;
grant execute on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) to authenticated, service_role;
grant execute on function public.matmove_set_active_customer_role(text) to authenticated, service_role;
grant execute on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
) then
    return v;
  end if;
  return null;
end;
$phone$;

revoke all on function public.matmove_customer_phone_match(text) from public, anon, authenticated;

-- MatMove multi-role identity and independent role KYC foundation.
-- This migration keeps profiles.role as the active dashboard mode for compatibility
-- with the existing ride, merchant, dispatch and wallet functions. user_roles stores
-- the complete requested/assigned role set; kyc_submissions stores approval per role.

begin;

alter table public.kyc_submissions
  add column if not exists details jsonb not null default '{}'::jsonb,
  add column if not exists review_version bigint not null default 0;

alter table public.matmove_kyc_drafts
  add column if not exists target_role public.user_role;

update public.matmove_kyc_drafts d
set target_role = (
  case
    when d.payload->>'ob_role' in ('rider','driver','merchant') then d.payload->>'ob_role'
    when p.role in ('rider','driver','merchant') then p.role
    when p.customer_onboarding_role in ('rider','driver','merchant') then p.customer_onboarding_role
    else 'rider'
  end
)::public.user_role
from public.profiles p
where p.id = d.user_id
  and d.target_role is null;

update public.matmove_kyc_drafts
set target_role = 'rider'::public.user_role
where target_role is null;

alter table public.matmove_kyc_drafts
  alter column target_role set not null;

alter table public.matmove_kyc_drafts
  drop constraint if exists matmove_kyc_drafts_pkey;

alter table public.matmove_kyc_drafts
  add constraint matmove_kyc_drafts_pkey primary key (user_id, target_role);

-- Safe compatibility backfill: only profiles with a valid customer active role
-- and no role memberships at all are backfilled. Conflicting/mixed role records
-- are intentionally left untouched for manual review.
insert into public.user_roles(profile_id, role)
select p.id, p.role::public.user_role
from public.profiles p
where p.role in ('rider','driver','merchant')
  and not exists (
    select 1 from public.user_roles ur where ur.profile_id = p.id
  )
on conflict (profile_id, role) do nothing;

create or replace function public.matmove_customer_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_roles jsonb := '[]'::jsonb;
  v_role_statuses jsonb := '{}'::jsonb;
  v_active_status text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot use the Customer Portal.';
    end if;
  end if;

  select * into p from public.profiles where id = auth.uid();
  if not found then
    return null;
  end if;

  if p.role is not null and p.role not in ('rider','driver','merchant') then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  if exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text not in ('rider','driver','merchant')
  ) then
    raise exception 'FORBIDDEN: A customer account is required.';
  end if;

  select coalesce(
    jsonb_agg(r.role::text order by (r.role::text = p.role::text) desc, r.role::text),
    '[]'::jsonb
  )
  into v_roles
  from public.user_roles r
  where r.profile_id = p.id
    and r.role::text in ('rider','driver','merchant');

  if jsonb_array_length(v_roles) = 0 and p.role in ('rider','driver','merchant') then
    v_roles := jsonb_build_array(p.role::text);
  end if;

  if p.role is null or not (v_roles ? p.role::text) then
    raise exception 'CONFLICT: Your active Customer role needs support review.';
  end if;

  select coalesce(jsonb_object_agg(x.role, x.status), '{}'::jsonb)
  into v_role_statuses
  from (
    select
      r.role::text as role,
      coalesce(
        (
          select s.status::text
          from public.kyc_submissions s
          where s.profile_id = p.id
            and s.target_role::text = r.role::text
          order by s.created_at desc, s.id desc
          limit 1
        ),
        case
          when r.role::text = p.role::text then coalesce(p.kyc_status::text, 'not_started')
          else 'not_started'
        end
      ) as status
    from public.user_roles r
    where r.profile_id = p.id
      and r.role::text in ('rider','driver','merchant')
  ) x;

  if not (v_role_statuses ? p.role::text) then
    v_role_statuses := v_role_statuses || jsonb_build_object(
      p.role::text, coalesce(p.kyc_status::text, 'not_started')
    );
  end if;

  v_active_status := coalesce(v_role_statuses->>p.role::text, p.kyc_status::text, 'not_started');

  return jsonb_build_object(
    'user', jsonb_build_object(
      'id', p.id,
      'email', p.email,
      'phone', coalesce(p.phone, ''),
      'firstName', coalesce(p.first_name, ''),
      'lastName', coalesce(p.last_name, '')
    ),
    'roles', v_roles,
    'activeRole', p.role::text,
    'roleStatuses', v_role_statuses,
    'kycStatus', v_active_status
  );
end;
$function$;

create or replace function public.matmove_save_customer_account(p_role text, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  u auth.users%rowtype;
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_phone text;
  v_active_role text;
  v_role_count integer := 0;
  v_existing_phone text;
  v_active_admin boolean := false;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in before completing your account.';
  end if;

  if to_regclass('public.matmove_staff_access') is not null then
    execute
      'select exists(select 1 from public.matmove_staff_access s where s.id=$1 and s.is_active=true and s.removed_at is null)'
      into v_active_admin using auth.uid();
    if v_active_admin then
      raise exception 'FORBIDDEN: An active Admin account cannot create a Customer account.';
    end if;
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose rider, driver or merchant.';
  end if;

  select * into u from auth.users where id = auth.uid() for update;
  if not found or nullif(u.email, '') is null then
    raise exception 'FORBIDDEN: An authenticated email account is required.';
  end if;

  v_phone := public.matmove_customer_phone(p_phone);
  if v_phone is null then
    raise exception 'INVALID: Enter a valid phone number, for example +232 76 000 000.';
  end if;

  if exists (
    select 1 from public.profiles other
    where other.id <> u.id
      and public.matmove_customer_phone_match(coalesce(nullif(other.phone,''), other.phone_number)) = v_phone
  ) then
    raise exception 'CONFLICT: This phone number is already registered. Sign in to that account or use another number.';
  end if;

  select * into p from public.profiles where id = u.id for update;

  if not found then
    v_active_role := v_role;
    insert into public.profiles(
      id, email, phone, phone_number, role, kyc_status,
      customer_onboarding_role, customer_account_started_at, updated_at
    )
    values (
      u.id, u.email, v_phone, v_phone, v_active_role, 'not_started',
      v_active_role, now(), now()
    );
  else
    if p.role is not null and p.role not in ('rider','driver','merchant') then
      raise exception 'FORBIDDEN: Administrative accounts cannot be converted here.';
    end if;

    if exists (
      select 1 from public.user_roles
      where profile_id = u.id and role::text not in ('rider','driver','merchant')
    ) then
      raise exception 'FORBIDDEN: Administrative roles cannot be changed here.';
    end if;

    select count(*) into v_role_count
    from public.user_roles where profile_id = u.id;

    if nullif(trim(coalesce(p.phone,'')), '') is not null
       or nullif(trim(coalesce(p.phone_number,'')), '') is not null then
      v_existing_phone := public.matmove_customer_phone(coalesce(nullif(p.phone,''), p.phone_number));
      if v_existing_phone is distinct from v_phone then
        raise exception 'LOCKED: Your MatMove phone number is already linked. Contact support to change it.';
      end if;
    end if;

    if p.role in ('rider','driver','merchant') then
      v_active_role := p.role;
    elsif v_role_count = 1 then
      select role::text into v_active_role
      from public.user_roles where profile_id = u.id limit 1;
    elsif v_role_count = 0 then
      v_active_role := v_role;
    else
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    if v_active_role not in ('rider','driver','merchant') then
      raise exception 'CONFLICT: Your active Customer role needs support review.';
    end if;

    update public.profiles
    set email = coalesce(nullif(email,''), u.email),
        phone = coalesce(nullif(phone,''), v_phone),
        phone_number = coalesce(nullif(phone_number,''), v_phone),
        role = v_active_role,
        customer_onboarding_role = coalesce(customer_onboarding_role, v_active_role),
        customer_account_started_at = coalesce(customer_account_started_at, now()),
        updated_at = now()
    where id = u.id;
  end if;

  -- The active role is always retained. A newly requested role is added; it
  -- never replaces another customer role or changes the active dashboard.
  insert into public.user_roles(profile_id, role)
  values (u.id, v_active_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  insert into public.user_roles(profile_id, role)
  values (u.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  perform public.ensure_matmove_wallets(u.id);

  return public.matmove_customer_me();
end;
$function$;

create or replace function public.matmove_customer_kyc_draft(p_role text)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  d public.matmove_kyc_drafts%rowtype;
  v_role text := lower(trim(coalesce(p_role, '')));
  v_status text;
  v_reason text;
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

  select * into p from public.profiles where id = auth.uid();
  select s.status::text, s.rejection_reason
    into v_status, v_reason
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_status is null and p.role = v_role then
    v_status := coalesce(p.kyc_status::text, 'not_started');
    v_reason := p.kyc_rejection_reason;
  end if;

  select * into d
  from public.matmove_kyc_drafts
  where user_id = p.id and target_role::text = v_role;

  return jsonb_build_object(
    'locked', v_status in ('approved','submitted','under_review'),
    'status', coalesce(v_status, 'not_started'),
    'reason', v_reason,
    'reviewVersion', coalesce(d.version, 0),
    'role', v_role,
    'payload', case when v_status in ('approved','submitted','under_review') then null else coalesce(d.payload, '{}'::jsonb) end,
    'step', coalesce(d.step, 'personal'),
    'version', coalesce(d.version, 0),
    'updatedAt', d.updated_at
  );
end;
$function$;

create or replace function public.matmove_customer_kyc_draft()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_customer_kyc_draft(v_role);
end;
$function$;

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

  v_payload := p_payload || jsonb_build_object('ob_role', v_role);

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

create or replace function public.matmove_save_kyc_draft(p_expected bigint, p_step text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare v_role text;
begin
  select role::text into v_role from public.profiles where id = auth.uid();
  return public.matmove_save_kyc_draft(p_expected, p_step, p_payload, v_role);
end;
$function$;

create or replace function public.matmove_submit_customer_kyc(
  p_role text,
  p_details jsonb,
  p_documents jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user uuid := auth.uid();
  v_role text := lower(trim(coalesce(p_role, '')));
  p public.profiles%rowtype;
  v_submission uuid;
  v_prior_status text;
  d jsonb;
  o record;
  v_types text[] := array[]::text[];
  v_paths text[] := array[]::text[];
  v_path text;
  v_type text;
  v_size bigint;
  v_dob date;
  v_phone text;
  v_first text;
  v_last text;
  v_details jsonb;
begin
  if v_user is null then
    raise exception 'FORBIDDEN: Sign in before submitting KYC.';
  end if;

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose Rider, Driver or Merchant.';
  end if;

  perform 1 from auth.users where id = v_user for update;
  if jsonb_typeof(p_details) is distinct from 'object'
     or jsonb_typeof(p_documents) is distinct from 'array' then
    raise exception 'INVALID: Personal details and uploaded documents are required.';
  end if;

  v_first := trim(coalesce(p_details->>'firstName',''));
  v_last := trim(coalesce(p_details->>'lastName',''));
  if length(v_first) < 2 or length(v_first) > 100
     or length(v_last) < 2 or length(v_last) > 100 then
    raise exception 'INVALID: Enter your first and last name.';
  end if;

  begin
    v_dob := (p_details->>'dateOfBirth')::date;
  exception when others then
    raise exception 'INVALID: Enter a valid date of birth.';
  end;

  if v_dob is null or v_dob >= current_date or v_dob < date '1900-01-01' then
    raise exception 'INVALID: Enter your actual date of birth.';
  end if;

  if length(trim(coalesce(p_details->>'residentialAddress',''))) < 5 then
    raise exception 'INVALID: Enter your residential address.';
  end if;

  v_phone := public.matmove_customer_phone(p_details->>'phone');
  perform public.matmove_save_customer_account(v_role, v_phone);

  select * into p from public.profiles where id = v_user for update;
  select s.status::text into v_prior_status
  from public.kyc_submissions s
  where s.profile_id = v_user and s.target_role::text = v_role
  order by s.created_at desc, s.id desc limit 1;

  if v_prior_status = 'approved' then
    select id into v_submission
    from public.kyc_submissions
    where profile_id = v_user and target_role::text = v_role and status::text = 'approved'
    order by created_at desc, id desc limit 1;
    return jsonb_build_object(
      'success', true, 'role', v_role, 'kyc_status', 'approved',
      'kyc_submission_id', v_submission, 'already_approved', true
    );
  end if;

  if v_prior_status in ('submitted','under_review') then
    raise exception 'LOCKED: Your % verification is already awaiting Admin review.', v_role;
  end if;

  if jsonb_array_length(p_documents) < 3 or jsonb_array_length(p_documents) > 12 then
    raise exception 'INVALID: Upload both sides of your National ID and a selfie.';
  end if;

  for d in select value from jsonb_array_elements(p_documents) loop
    v_path := d->>'storage_path';
    v_type := d->>'document_type';

    if v_type is null or v_type not in (
      'identity_front','identity_back','drivers_license_front',
      'drivers_license_back','business_document','selfie'
    ) then
      raise exception 'INVALID: Unsupported KYC document type.';
    end if;

    if v_path is null or left(v_path, length(v_user::text)+1) <> v_user::text||'/'
       or v_path like '%/../%' or v_path = any(v_paths) then
      raise exception 'INVALID: Each document must be a distinct upload belonging to your account.';
    end if;

    select metadata into o
    from storage.objects
    where bucket_id = 'kyc-documents' and name = v_path;
    if not found then
      raise exception 'INVALID: An upload could not be verified. Upload it again before submitting.';
    end if;

    if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
      raise exception 'INVALID: Uploaded file size could not be verified.';
    end if;

    v_size := (o.metadata->>'size')::bigint;
    if v_size < 1 or v_size > 10485760
       or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
       or (v_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
      raise exception 'INVALID: Use supported images or PDF files, up to 10 MB; the selfie must be an image.';
    end if;

    v_paths := array_append(v_paths, v_path);
    v_types := array_append(v_types, v_type);
  end loop;

  if not ('identity_front' = any(v_types) and 'identity_back' = any(v_types) and 'selfie' = any(v_types)) then
    raise exception 'INVALID: Every role must submit National ID front, National ID back and a selfie.';
  end if;

  if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
    raise exception 'INVALID: Driver applicants must also upload the driving licence.';
  end if;

  if v_role = 'merchant'
     and coalesce(p_details->>'businessType','') <> 'Digital / Online Only'
     and not ('business_document' = any(v_types)) then
    raise exception 'INVALID: Merchant applicants must also upload their business document.';
  end if;

  v_details := p_details - 'idNumber' - 'nationalId' - 'nin' - 'passcode' - 'password';

  select id into v_submission
  from public.kyc_submissions
  where profile_id = v_user
    and target_role::text = v_role
    and status::text = 'draft'
  order by created_at desc, id desc
  limit 1;

  if v_submission is null then
    insert into public.kyc_submissions(
      profile_id, target_role, status, submitted_at, details, review_version
    )
    values (
      v_user, v_role::public.user_role, 'submitted'::public.kyc_status,
      now(), v_details, 0
    )
    returning id into v_submission;
  else
    update public.kyc_submissions
    set status = 'submitted'::public.kyc_status,
        submitted_at = now(),
        details = v_details,
        rejection_reason = null,
        reviewed_at = null,
        reviewer_id = null
    where id = v_submission;
  end if;

  delete from public.kyc_documents where submission_id = v_submission;

  for d in select value from jsonb_array_elements(p_documents) loop
    select (metadata->>'size')::bigint into v_size
    from storage.objects
    where bucket_id = 'kyc-documents' and name = d->>'storage_path';

    insert into public.kyc_documents(
      submission_id, document_type, storage_path, file_name, file_size_bytes
    )
    values (
      v_submission, d->>'document_type', d->>'storage_path',
      left(coalesce(d->>'file_name','Document'), 200), v_size
    );
  end loop;

  update public.profiles
  set first_name = v_first,
      last_name = v_last,
      full_name = concat_ws(' ', v_first, nullif(trim(p_details->>'middleName'), ''), v_last),
      date_of_birth = v_dob,
      nationality = nullif(p_details->>'nationality',''),
      country = coalesce(nullif(p_details->>'country',''), 'Sierra Leone'),
      city = nullif(p_details->>'city',''),
      residential_address = trim(p_details->>'residentialAddress'),
      address = trim(p_details->>'residentialAddress'),
      updated_at = now()
  where id = v_user;

  -- Legacy profile fields represent the active role only; a secondary role
  -- submission must never overwrite an existing active dashboard's KYC data.
  if p.role::text = v_role then
    update public.profiles
    set vehicle_type = case when v_role = 'driver' then nullif(p_details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(p_details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(p_details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(p_details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(p_details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(p_details->>'businessRegNumber','') else tax_id end,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
        kyc_status = 'submitted'::public.kyc_status,
        kyc_rejection_reason = null,
        kyc_reviewed_at = null,
        kyc_reviewed_by = null,
        kyc_review_version = kyc_review_version + 1,
        updated_at = now()
    where id = v_user;
  end if;

  delete from public.matmove_kyc_drafts
  where user_id = v_user and target_role::text = v_role;

  return jsonb_build_object(
    'success', true,
    'role', v_role,
    'kyc_status', 'submitted',
    'kyc_submission_id', v_submission,
    'documents_saved', jsonb_array_length(p_documents)
  );
end;
$function$;

create or replace function public.matmove_review_customer_kyc(
  p_profile uuid,
  p_submission uuid,
  p_expected_version bigint,
  p_decision text,
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_submission public.kyc_submissions%rowtype;
  d record;
  o record;
  v_role text;
  v_types text[] := array[]::text[];
  v_reason text := btrim(coalesce(p_reason,''));
  v_version bigint;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_decision is null or p_decision not in ('approved','rejected','resubmission_required') then
    raise exception 'INVALID: Choose an approval or rejection decision.';
  end if;

  if p_decision <> 'approved' and (length(v_reason) < 3 or length(v_reason) > 2000) then
    raise exception 'INVALID: Enter a rejection reason between 3 and 2000 characters.';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_profile
  for update;

  if not found or v_profile.role is null
     or v_profile.role not in ('rider','driver','merchant') then
    raise exception 'NOT_FOUND: Customer profile not found.';
  end if;

  select * into v_submission
  from public.kyc_submissions
  where id = p_submission and profile_id = v_profile.id
  for update;

  if not found or v_submission.target_role::text not in ('rider','driver','merchant') then
    raise exception 'CONFLICT: The selected role application could not be found.';
  end if;

  if p_expected_version is null or v_submission.review_version <> p_expected_version then
    raise exception 'CONFLICT: This verification changed. Refresh the review queue.';
  end if;

  if v_submission.status::text not in ('submitted','under_review') then
    raise exception 'CONFLICT: Only a submitted role application can be reviewed.';
  end if;

  v_role := v_submission.target_role::text;

  if p_decision = 'approved' then
    if length(coalesce(v_profile.first_name,'')) < 2
       or length(coalesce(v_profile.last_name,'')) < 2
       or v_profile.date_of_birth is null
       or v_profile.date_of_birth >= current_date then
      raise exception 'INVALID: The customer must submit complete personal information.';
    end if;

    for d in
      select * from public.kyc_documents where submission_id = v_submission.id
    loop
      if left(d.storage_path, length(v_profile.id::text)+1) <> v_profile.id::text||'/'
         or d.storage_path like '%/../%' then
        raise exception 'INVALID: Document ownership could not be verified.';
      end if;

      select metadata into o
      from storage.objects
      where bucket_id = 'kyc-documents' and name = d.storage_path;

      if not found then
        raise exception 'INVALID: A submitted document is missing from storage.';
      end if;

      if coalesce(o.metadata->>'size','') !~ '^[0-9]+$' then
        raise exception 'INVALID: Document size could not be verified.';
      end if;

      if (o.metadata->>'size')::bigint not between 1 and 10485760
         or coalesce(o.metadata->>'mimetype','') not in ('image/jpeg','image/png','image/webp','application/pdf')
         or (d.document_type = 'selfie' and o.metadata->>'mimetype' = 'application/pdf') then
        raise exception 'INVALID: A submitted document is invalid.';
      end if;
      v_types := array_append(v_types, d.document_type);
    end loop;

    if not (
      'identity_front' = any(v_types)
      and 'identity_back' = any(v_types)
      and 'selfie' = any(v_types)
    ) then
      raise exception 'INVALID: Both sides of the National ID and a selfie are required.';
    end if;

    if v_role = 'driver' and not ('drivers_license_front' = any(v_types)) then
      raise exception 'INVALID: A driving licence is required for Driver approval.';
    end if;

    if v_role = 'merchant'
       and coalesce(v_submission.details->>'businessType','') <> 'Digital / Online Only'
       and not ('business_document' = any(v_types)) then
      raise exception 'INVALID: A business document is required for Merchant approval.';
    end if;
  end if;

  v_version := v_submission.review_version + 1;

  update public.kyc_submissions
  set status = p_decision::public.kyc_status,
      rejection_reason = case when p_decision = 'approved' then null else v_reason end,
      reviewed_at = now(),
      reviewer_id = auth.uid(),
      review_version = v_version
  where id = v_submission.id;

  insert into public.user_roles(profile_id, role)
  values (v_profile.id, v_role::public.user_role)
  on conflict (profile_id, role) do nothing;

  if p_decision = 'approved' then
    perform public.ensure_matmove_wallets(v_profile.id);
  end if;

  if v_profile.role::text = v_role then
    update public.profiles
    set kyc_status = p_decision::public.kyc_status,
        kyc_rejection_reason = case when p_decision = 'approved' then null else v_reason end,
        kyc_reviewed_at = now(),
        kyc_reviewed_by = auth.uid(),
        kyc_review_version = kyc_review_version + 1,
        id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_front' order by created_at,id limit 1),
        id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'identity_back' order by created_at,id limit 1),
        selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'selfie' order by created_at,id limit 1),
        license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'drivers_license_front' order by created_at,id limit 1),
        business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission.id and document_type = 'business_document' order by created_at,id limit 1),
        vehicle_type = case when v_role = 'driver' then nullif(v_submission.details->>'vehicleType','') else vehicle_type end,
        plate_number = case when v_role = 'driver' then nullif(v_submission.details->>'plateNumber','') else plate_number end,
        driver_license_no = case when v_role = 'driver' then nullif(v_submission.details->>'driverLicenseNumber','') else driver_license_no end,
        business_name = case when v_role = 'merchant' then nullif(v_submission.details->>'businessName','') else business_name end,
        business_type = case when v_role = 'merchant' then nullif(v_submission.details->>'businessType','') else business_type end,
        tax_id = case when v_role = 'merchant' then nullif(v_submission.details->>'businessRegNumber','') else tax_id end,
        updated_at = now()
    where id = v_profile.id;
  end if;

  insert into public.matmove_kyc_review_events(
    profile_id, submission_id, reviewer_id, decision, reason, review_version
  )
  values (
    v_profile.id, v_submission.id, auth.uid(), p_decision,
    case when p_decision = 'approved' then null else v_reason end, v_version
  );

  if p_decision = 'approved' then
    delete from public.matmove_kyc_drafts
    where user_id = v_profile.id and target_role::text = v_role;
  end if;

  return jsonb_build_object(
    'success', true,
    'profileId', v_profile.id,
    'submissionId', v_submission.id,
    'targetRole', v_role,
    'status', p_decision,
    'reason', case when p_decision = 'approved' then null else v_reason end,
    'reviewVersion', v_version
  );
end;
$function$;

create or replace function public.matmove_set_active_customer_role(p_role text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  p public.profiles%rowtype;
  v_role text := lower(trim(coalesce(p_role,'')));
  v_status text;
  v_submission uuid;
  v_details jsonb := '{}'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'FORBIDDEN: Sign in first.';
  end if;
  perform public.matmove_customer_me();

  if v_role not in ('rider','driver','merchant') then
    raise exception 'INVALID: Choose a valid MatMove role.';
  end if;

  select * into p from public.profiles where id = auth.uid() for update;
  if not found then
    raise exception 'NOT_FOUND: Customer account not found.';
  end if;

  if not exists (
    select 1 from public.user_roles r
    where r.profile_id = p.id and r.role::text = v_role
  ) then
    raise exception 'FORBIDDEN: This role is not part of your MatMove account.';
  end if;

  select s.id, s.status::text, s.details
    into v_submission, v_status, v_details
  from public.kyc_submissions s
  where s.profile_id = p.id and s.target_role::text = v_role
  order by s.created_at desc, s.id desc
  limit 1;

  if v_role in ('driver','merchant')
     and v_status is distinct from 'approved'
     and not (p.role::text = v_role and p.kyc_status::text = 'approved' and v_submission is null) then
    raise exception 'FORBIDDEN: This role must be approved by MatMove Admin before it can be activated.';
  end if;

  if v_role = p.role::text then
    return public.matmove_customer_me();
  end if;

  update public.profiles
  set role = v_role,
      kyc_status = coalesce(v_status::public.kyc_status, 'not_started'::public.kyc_status),
      kyc_rejection_reason = case when v_status in ('rejected','resubmission_required') then (
        select s.rejection_reason from public.kyc_submissions s where s.id = v_submission
      ) else null end,
      id_card_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_front' order by created_at,id limit 1),
      id_card_back_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'identity_back' order by created_at,id limit 1),
      selfie_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'selfie' order by created_at,id limit 1),
      license_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'drivers_license_front' order by created_at,id limit 1),
      business_doc_url = (select storage_path from public.kyc_documents where submission_id = v_submission and document_type = 'business_document' order by created_at,id limit 1),
      vehicle_type = case when v_role = 'driver' then nullif(v_details->>'vehicleType','') else vehicle_type end,
      plate_number = case when v_role = 'driver' then nullif(v_details->>'plateNumber','') else plate_number end,
      driver_license_no = case when v_role = 'driver' then nullif(v_details->>'driverLicenseNumber','') else driver_license_no end,
      business_name = case when v_role = 'merchant' then nullif(v_details->>'businessName','') else business_name end,
      business_type = case when v_role = 'merchant' then nullif(v_details->>'businessType','') else business_type end,
      tax_id = case when v_role = 'merchant' then nullif(v_details->>'businessRegNumber','') else tax_id end,
      updated_at = now()
  where id = p.id;

  perform public.ensure_matmove_wallets(p.id);
  return public.matmove_customer_me();
end;
$function$;

-- Merchant-only catalogue operations must require an approved Merchant application.
create or replace function public.matmove_catalog_is_merchant()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_profile public.profiles%rowtype;
  v_status text;
begin
  if auth.uid() is null then return false; end if;
  if exists (
    select 1 from public.matmove_staff_access
    where id = auth.uid() and is_active and removed_at is null
  ) then return false; end if;

  select * into v_profile from public.profiles where id = auth.uid();
  if not found or v_profile.role::text <> 'merchant' then return false; end if;

  select s.status::text into v_status
  from public.kyc_submissions s
  where s.profile_id = v_profile.id and s.target_role::text = 'merchant'
  order by s.created_at desc, s.id desc limit 1;

  return coalesce(v_status, v_profile.kyc_status::text) = 'approved';
exception when others then
  return false;
end;
$function$;

-- The role-aware queue is deliberately sourced from submissions, not profiles.role.
create or replace function public.matmove_admin_kyc_queue_page(
  p_status text default 'pending',
  p_role text default 'all',
  p_search text default '',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_limit integer := coalesce(p_limit, 25);
  v_offset integer := coalesce(p_offset, 0);
  v_search text := left(btrim(coalesce(p_search, '')), 120);
  v_total integer := 0;
  v_rows jsonb := '[]'::jsonb;
  v_status_counts jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or not public.matmove_admin_any(array['kyc']::text[]) then
    raise exception 'FORBIDDEN: KYC review access is required.';
  end if;

  if p_status not in ('all','pending','approved','rejected','resubmission_required')
     or p_role not in ('all','rider','driver','merchant')
     or v_limit not between 1 and 100
     or v_offset not between 0 and 100000 then
    raise exception 'INVALID: KYC queue filters are invalid.';
  end if;

  select count(*)::integer into v_total
  from public.kyc_submissions s
  join public.profiles p on p.id = s.profile_id
  where s.target_role::text in ('rider','driver','merchant')
    and s.submitted_at is not null
    and (p_role = 'all' or s.target_role::text = p_role)
    and (
      p_status = 'all'
      or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
    )
    and (
      v_search = ''
      or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
    );

  select coalesce(jsonb_object_agg(counts.status, counts.total), '{}'::jsonb)
  into v_status_counts
  from (
    select
      case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end as status,
      count(*)::integer as total
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    group by case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end
  ) counts;

  select coalesce(
    jsonb_agg(q.row_value order by q.submitted_at desc nulls last, q.submission_id desc),
    '[]'::jsonb
  )
  into v_rows
  from (
    select
      jsonb_build_object(
        'id', s.id,
        'profile_id', p.id,
        'submission_id', s.id,
        'target_role', s.target_role::text,
        'status', case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end,
        'rejection_reason', s.rejection_reason,
        'submitted_at', s.submitted_at,
        'created_at', s.created_at,
        'review_version', s.review_version,
        'details', s.details,
        'profile', to_jsonb(p) - 'passcode'
      ) as row_value,
      s.submitted_at,
      s.id as submission_id
    from public.kyc_submissions s
    join public.profiles p on p.id = s.profile_id
    where s.target_role::text in ('rider','driver','merchant')
      and s.submitted_at is not null
      and (p_role = 'all' or s.target_role::text = p_role)
      and (
        p_status = 'all'
        or case when s.status::text in ('submitted','under_review') then 'pending' else s.status::text end = p_status
      )
      and (
        v_search = ''
        or concat_ws(' ', p.full_name, p.first_name, p.last_name, p.email, p.phone, p.phone_number) ilike '%'||v_search||'%'
      )
    order by s.submitted_at desc nulls last, s.id desc
    limit v_limit offset v_offset
  ) q;

  return jsonb_build_object(
    'rows', v_rows,
    'total_count', v_total,
    'status_counts', v_status_counts,
    'has_more', (v_offset + jsonb_array_length(v_rows)) < v_total
  );
end;
$function$;

revoke all on function public.matmove_customer_me() from public, anon;
revoke all on function public.matmove_save_customer_account(text,text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft(text) from public, anon;
revoke all on function public.matmove_customer_kyc_draft() from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) from public, anon;
revoke all on function public.matmove_save_kyc_draft(bigint,text,jsonb) from public, anon;
revoke all on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) from public, anon;
revoke all on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) from public, anon;
revoke all on function public.matmove_set_active_customer_role(text) from public, anon;
revoke all on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) from public, anon;

grant execute on function public.matmove_customer_me() to authenticated, service_role;
grant execute on function public.matmove_save_customer_account(text,text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft(text) to authenticated, service_role;
grant execute on function public.matmove_customer_kyc_draft() to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb,text) to authenticated, service_role;
grant execute on function public.matmove_save_kyc_draft(bigint,text,jsonb) to authenticated, service_role;
grant execute on function public.matmove_submit_customer_kyc(text,jsonb,jsonb) to authenticated, service_role;
grant execute on function public.matmove_review_customer_kyc(uuid,uuid,bigint,text,text) to authenticated, service_role;
grant execute on function public.matmove_set_active_customer_role(text) to authenticated, service_role;
grant execute on function public.matmove_admin_kyc_queue_page(text,text,text,integer,integer) to authenticated, service_role;

notify pgrst, 'reload schema';
commit;
