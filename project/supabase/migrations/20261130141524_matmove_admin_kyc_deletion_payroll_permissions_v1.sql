-- Grant account-deletion queue access and an explicit Customer Governance payroll-conversion capability.

-- The payroll capability is separate from Payroll financial permissions.

CREATE OR REPLACE FUNCTION public.matmove_staff_permissions_valid(p_permissions jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  select case
    when jsonb_typeof(p_permissions) is distinct from 'array' then false
    else
      jsonb_array_length(p_permissions) between 1 and 30
      and not exists (
        select 1 from jsonb_array_elements(p_permissions) e
        where jsonb_typeof(e)<>'string'
          or not (e#>>'{}'=any(array[
            'dashboard','dispatch','concierge','travel.overview','travel.manifest','travel.boarding','travel.payments',
            'events.overview','events.sales','events.checkin','pricing','kyc','customers','account-deletions','customers.payroll_conversion','financials','special',
            'transactions','payouts','games.overview','games.players','games.entries','games.winnings','games.settings',
            'games.recovery','notifications','support','staff','logs','sports'
          ]::text[]))
      )
      and (not exists (select 1 from jsonb_array_elements(p_permissions) e where e#>>'{}'='customers.payroll_conversion')
           or exists (select 1 from jsonb_array_elements(p_permissions) e where e#>>'{}'='customers'))
      and (select count(distinct e) from jsonb_array_elements(p_permissions) e)=jsonb_array_length(p_permissions)
  end;
$function$;


CREATE OR REPLACE FUNCTION public.matmove_admin_set_staff_role(p_user_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_role text;
  v_original text;
begin
  if auth.uid() is null or (
    not exists (
      select 1 from public.matmove_staff_access
      where id=auth.uid() and is_owner and is_active and removed_at is null
    )
    and not public.matmove_admin_can('customers.payroll_conversion')
  ) then
    raise exception 'FORBIDDEN: Customer Payroll conversion permission is required.';
  end if;

  select role::text into v_role
  from public.profiles
  where id=p_user_id
  for update;

  if not found then return false; end if;

  v_original := public.matmove_staff_resolve_customer_role(p_user_id);
  if v_original not in ('rider','driver','merchant') then
    raise exception 'CONFLICT: Original Customer role could not be verified.';
  end if;

  if v_role not in ('rider','driver','merchant','staff') then
    raise exception 'CONFLICT: Only a verified Customer account can be added to payroll.';
  end if;

  update public.profiles
  set role = case when role::text='staff' then v_original else role end,
      customer_onboarding_role = coalesce(customer_onboarding_role,v_original),
      is_payroll_staff = true,
      updated_at = clock_timestamp()
  where id=p_user_id;

  return true;
end;
$function$;


CREATE OR REPLACE FUNCTION public.matmove_admin_account_deletion_requests(p_action text DEFAULT 'list'::text, p_user_id uuid DEFAULT NULL::uuid, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  actor uuid := auth.uid();
  request_row public.matmove_account_deletion_requests%rowtype;
  rows jsonb;
begin
  if actor is null or not public.matmove_admin_can('account-deletions') then
    raise exception 'FORBIDDEN: Account Deletion Requests permission is required.';
  end if;

  if p_action = 'list' then
    select coalesce(jsonb_agg(to_jsonb(q) order by q.requested_at desc), '[]'::jsonb)
      into rows
    from (
      select dr.id, dr.user_id, dr.reason, dr.status, dr.requested_at,
             dr.reviewed_at, dr.reviewed_by, dr.review_note,
             profile.full_name, profile.email, profile.phone, profile.role
      from public.matmove_account_deletion_requests dr
      join public.profiles profile on profile.id = dr.user_id
      order by dr.requested_at desc
      limit 250
    ) q;
    return jsonb_build_object('rows', rows);
  end if;

  if p_action not in ('under_review','reject')
     or p_user_id is null
     or p_note is null
     or length(btrim(p_note)) < 3
     or length(p_note) > 500 then
    raise exception 'INVALID: Enter a valid review action and note.';
  end if;

  select dr.* into request_row
  from public.matmove_account_deletion_requests dr
  where dr.user_id = p_user_id
    and dr.status in ('requested','under_review')
  order by dr.requested_at desc
  limit 1
  for update;

  if not found then
    raise exception 'NOT_FOUND: Open account deletion request not found.';
  end if;

  update public.matmove_account_deletion_requests
  set status = case when p_action = 'reject' then 'rejected' else 'under_review' end,
      reviewed_at = clock_timestamp(),
      reviewed_by = actor,
      review_note = btrim(p_note)
  where id = request_row.id
  returning * into request_row;

  if p_action = 'reject' then
    update public.profiles
    set account_deletion_requested_at = null,
        updated_at = clock_timestamp()
    where id = p_user_id;
  end if;

  return jsonb_build_object(
    'success', true,
    'userId', p_user_id,
    'status', request_row.status,
    'requestId', request_row.id
  );
end;
$function$;
