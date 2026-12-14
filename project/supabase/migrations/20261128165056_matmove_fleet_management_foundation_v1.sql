-- MatMove Fleet Management: isolated organisations, assigned vehicles and drivers.
-- Fleet Managers use a separate membership/session model; they are not Admin staff
-- and their customer/driver profile role is never changed.
begin;

create table if not exists public.matmove_fleets (
  id uuid primary key default gen_random_uuid(),
  fleet_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  name text not null check (length(btrim(name)) between 2 and 120),
  fleet_kind text not null check (fleet_kind in ('internal', 'partner')),
  status text not null default 'active' check (status in ('active', 'suspended', 'closed')),
  contact_name text,
  contact_email text,
  contact_phone text,
  address text,
  city text,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.matmove_fleet_memberships (
  id uuid primary key default gen_random_uuid(),
  fleet_id uuid not null references public.matmove_fleets(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'manager' check (role in ('manager')),
  status text not null default 'active' check (status in ('active', 'suspended', 'removed')),
  invited_email text,
  requires_password_setup boolean not null default false,
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (fleet_id, user_id)
);

create index if not exists matmove_fleet_memberships_user_status_idx
  on public.matmove_fleet_memberships(user_id, status);
create index if not exists matmove_fleet_memberships_fleet_status_idx
  on public.matmove_fleet_memberships(fleet_id, status);

create table if not exists public.matmove_fleet_vehicles (
  id uuid primary key default gen_random_uuid(),
  fleet_id uuid not null references public.matmove_fleets(id) on delete cascade,
  registration_number text not null check (length(btrim(registration_number)) between 2 and 30),
  vehicle_type text not null check (length(btrim(vehicle_type)) between 2 and 40),
  make text,
  model text,
  colour text,
  manufacture_year integer check (manufacture_year is null or manufacture_year between 1950 and 2100),
  status text not null default 'active' check (status in ('active', 'maintenance', 'suspended', 'retired')),
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists matmove_fleet_vehicles_registration_uidx
  on public.matmove_fleet_vehicles(fleet_id, lower(registration_number));
create index if not exists matmove_fleet_vehicles_fleet_status_idx
  on public.matmove_fleet_vehicles(fleet_id, status);

create table if not exists public.matmove_fleet_driver_invites (
  id uuid primary key default gen_random_uuid(),
  fleet_id uuid not null references public.matmove_fleets(id) on delete cascade,
  driver_id uuid not null references auth.users(id) on delete cascade,
  vehicle_id uuid not null references public.matmove_fleet_vehicles(id) on delete restrict,
  driver_phone_snapshot text not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'cancelled', 'expired')),
  invited_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  response_note text
);

create unique index if not exists matmove_fleet_pending_driver_invite_uidx
  on public.matmove_fleet_driver_invites(driver_id)
  where status = 'pending';
create index if not exists matmove_fleet_driver_invites_fleet_created_idx
  on public.matmove_fleet_driver_invites(fleet_id, created_at desc);
create index if not exists matmove_fleet_driver_invites_driver_status_idx
  on public.matmove_fleet_driver_invites(driver_id, status);

create table if not exists public.matmove_fleet_driver_assignments (
  id uuid primary key default gen_random_uuid(),
  fleet_id uuid not null references public.matmove_fleets(id) on delete cascade,
  driver_id uuid not null references auth.users(id) on delete restrict,
  vehicle_id uuid not null references public.matmove_fleet_vehicles(id) on delete restrict,
  invite_id uuid references public.matmove_fleet_driver_invites(id) on delete set null,
  status text not null default 'active' check (status in ('active', 'ended')),
  invited_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz not null default now(),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  ended_by uuid references auth.users(id) on delete set null,
  end_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'active' and ends_at is null) or (status = 'ended' and ends_at is not null))
);

create unique index if not exists matmove_fleet_driver_one_active_assignment_uidx
  on public.matmove_fleet_driver_assignments(driver_id)
  where status = 'active';
create unique index if not exists matmove_fleet_vehicle_one_active_assignment_uidx
  on public.matmove_fleet_driver_assignments(vehicle_id)
  where status = 'active';
create index if not exists matmove_fleet_driver_assignments_fleet_status_idx
  on public.matmove_fleet_driver_assignments(fleet_id, status);
create index if not exists matmove_fleet_driver_assignments_driver_status_idx
  on public.matmove_fleet_driver_assignments(driver_id, status);

create table if not exists public.matmove_fleet_trip_links (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  fleet_id uuid not null references public.matmove_fleets(id) on delete cascade,
  driver_id uuid not null references auth.users(id) on delete restrict,
  vehicle_id uuid not null references public.matmove_fleet_vehicles(id) on delete restrict,
  driver_assignment_id uuid not null references public.matmove_fleet_driver_assignments(id) on delete restrict,
  is_current boolean not null default true,
  booking_status text not null,
  linked_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (booking_id, driver_id)
);

create index if not exists matmove_fleet_trip_links_fleet_current_idx
  on public.matmove_fleet_trip_links(fleet_id, is_current, linked_at desc);
create index if not exists matmove_fleet_trip_links_booking_idx
  on public.matmove_fleet_trip_links(booking_id);

create table if not exists public.matmove_fleet_manager_sessions (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  revoked_at timestamptz,
  device_label text,
  user_agent text
);

create index if not exists matmove_fleet_manager_sessions_user_active_idx
  on public.matmove_fleet_manager_sessions(user_id, last_activity_at desc)
  where revoked_at is null;

create table if not exists public.matmove_fleet_audit_events (
  id uuid primary key default gen_random_uuid(),
  fleet_id uuid references public.matmove_fleets(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists matmove_fleet_audit_events_fleet_created_idx
  on public.matmove_fleet_audit_events(fleet_id, created_at desc);

-- Updated-at trigger helper.
create or replace function public.matmove_fleet_set_updated_at()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $function$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$function$;

drop trigger if exists matmove_fleets_updated_at on public.matmove_fleets;
create trigger matmove_fleets_updated_at before update on public.matmove_fleets
for each row execute function public.matmove_fleet_set_updated_at();

drop trigger if exists matmove_fleet_memberships_updated_at on public.matmove_fleet_memberships;
create trigger matmove_fleet_memberships_updated_at before update on public.matmove_fleet_memberships
for each row execute function public.matmove_fleet_set_updated_at();

drop trigger if exists matmove_fleet_vehicles_updated_at on public.matmove_fleet_vehicles;
create trigger matmove_fleet_vehicles_updated_at before update on public.matmove_fleet_vehicles
for each row execute function public.matmove_fleet_set_updated_at();

drop trigger if exists matmove_fleet_driver_assignments_updated_at on public.matmove_fleet_driver_assignments;
create trigger matmove_fleet_driver_assignments_updated_at before update on public.matmove_fleet_driver_assignments
for each row execute function public.matmove_fleet_set_updated_at();

-- Owner-only check. Unlike a general Admin permission, only the active Main Owner
-- may create partner organisations or manage Fleet Manager memberships.
create or replace function public.matmove_fleet_owner()
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select public.matmove_admin_session_valid()
    and exists (
      select 1
      from public.matmove_staff_access staff
      where staff.id = auth.uid()
        and staff.is_owner = true
        and staff.is_active = true
        and staff.removed_at is null
    );
$function$;

create or replace function public.matmove_fleet_session_valid()
returns boolean
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid;
begin
  if v_user_id is null
     or coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2'
     or not exists (
       select 1
       from jsonb_array_elements(coalesce(auth.jwt()->'amr', '[]'::jsonb)) method
       where method->>'method' = 'totp'
     ) then
    return false;
  end if;

  begin
    v_session_id := nullif(auth.jwt()->>'session_id', '')::uuid;
  exception when others then
    return false;
  end;
  if v_session_id is null then return false; end if;

  return exists (
    select 1
    from auth.sessions auth_session
    join public.matmove_fleet_manager_sessions registry
      on registry.session_id = auth_session.id
     and registry.user_id = auth_session.user_id
    where auth_session.id = v_session_id
      and auth_session.user_id = v_user_id
      and auth_session.aal = 'aal2'
      and registry.revoked_at is null
      and registry.started_at > now() - interval '24 hours'
      and registry.last_activity_at > now() - interval '15 minutes'
      and exists (
        select 1
        from public.matmove_fleet_memberships membership
        join public.matmove_fleets fleet on fleet.id = membership.fleet_id
        where membership.user_id = v_user_id
          and membership.status = 'active'
          and fleet.status = 'active'
      )
  );
end;
$function$;

create or replace function public.matmove_fleet_manager_can_access(p_fleet_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select public.matmove_fleet_owner()
    or (
      public.matmove_fleet_session_valid()
      and exists (
        select 1
        from public.matmove_fleet_memberships membership
        join public.matmove_fleets fleet on fleet.id = membership.fleet_id
        where membership.fleet_id = p_fleet_id
          and membership.user_id = auth.uid()
          and membership.status = 'active'
          and fleet.status = 'active'
      )
    );
$function$;

create or replace function public.matmove_fleet_manager_me()
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select jsonb_build_object(
    'id', auth.uid(),
    'memberships', coalesce(jsonb_agg(jsonb_build_object(
      'membershipId', membership.id,
      'fleetId', fleet.id,
      'fleetCode', fleet.fleet_code,
      'fleetName', fleet.name,
      'fleetKind', fleet.fleet_kind,
      'fleetStatus', fleet.status,
      'role', membership.role,
      'requiresPasswordSetup', membership.requires_password_setup
    ) order by fleet.name), '[]'::jsonb),
    'isActive', count(*) > 0,
    'requiresPasswordSetup', coalesce(bool_or(membership.requires_password_setup), false)
  )
  from public.matmove_fleet_memberships membership
  join public.matmove_fleets fleet on fleet.id = membership.fleet_id
  where membership.user_id = auth.uid()
    and membership.status = 'active'
    and fleet.status = 'active';
$function$;

create or replace function public.matmove_fleet_session_touch(
  p_device_label text default null,
  p_user_agent text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_user_id uuid := auth.uid();
  v_session_id uuid;
  v_row public.matmove_fleet_manager_sessions%rowtype;
  v_now timestamptz := clock_timestamp();
begin
  if v_user_id is null then
    raise exception 'AUTH: Sign in to MatMove Fleet.';
  end if;
  if coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2'
     or not exists (
       select 1
       from jsonb_array_elements(coalesce(auth.jwt()->'amr', '[]'::jsonb)) method
       where method->>'method' = 'totp'
     ) then
    raise exception 'MFA_REQUIRED: Verify your Fleet Manager authenticator before continuing.';
  end if;
  if exists (
    select 1 from public.matmove_fleet_memberships membership
    where membership.user_id = v_user_id
      and membership.status = 'active'
      and membership.requires_password_setup = true
  ) then
    raise exception 'PASSWORD_SETUP_REQUIRED: Set a new password before entering Fleet Management.';
  end if;

  begin
    v_session_id := nullif(auth.jwt()->>'session_id', '')::uuid;
  exception when others then
    raise exception 'SESSION_INVALID: This Fleet Manager sign-in has no valid session identifier.';
  end;
  if v_session_id is null then
    raise exception 'SESSION_INVALID: This Fleet Manager sign-in has no valid session identifier.';
  end if;
  if not exists (
    select 1 from auth.sessions auth_session
    where auth_session.id = v_session_id
      and auth_session.user_id = v_user_id
      and auth_session.aal = 'aal2'
  ) then
    raise exception 'SESSION_INVALID: The Supabase Auth session is no longer active.';
  end if;
  if not exists (
    select 1
    from public.matmove_fleet_memberships membership
    join public.matmove_fleets fleet on fleet.id = membership.fleet_id
    where membership.user_id = v_user_id
      and membership.status = 'active'
      and fleet.status = 'active'
  ) then
    raise exception 'FLEET_ACCESS_REVOKED: This account has no active Fleet Manager assignment.';
  end if;

  insert into public.matmove_fleet_manager_sessions(session_id, user_id, device_label, user_agent)
  values (
    v_session_id, v_user_id,
    left(nullif(btrim(p_device_label), ''), 120),
    left(nullif(btrim(p_user_agent), ''), 500)
  )
  on conflict (session_id) do nothing;

  select * into v_row
  from public.matmove_fleet_manager_sessions
  where session_id = v_session_id
  for update;

  if not found or v_row.user_id <> v_user_id then
    raise exception 'SESSION_INVALID: The Fleet Manager session could not be verified.';
  end if;
  if v_row.revoked_at is not null then
    raise exception 'SESSION_REVOKED: This Fleet Manager session has been revoked. Sign in again.';
  end if;
  if v_row.started_at <= v_now - interval '24 hours' then
    raise exception 'SESSION_EXPIRED: The 24-hour maximum Fleet Manager session lifetime has been reached.';
  end if;
  if v_row.last_activity_at <= v_now - interval '15 minutes' then
    raise exception 'SESSION_EXPIRED: Fleet Manager access expired after 15 minutes of inactivity.';
  end if;

  update public.matmove_fleet_manager_sessions
  set last_activity_at = v_now,
      device_label = coalesce(left(nullif(btrim(p_device_label), ''), 120), device_label),
      user_agent = coalesce(left(nullif(btrim(p_user_agent), ''), 500), user_agent)
  where session_id = v_session_id;

  return jsonb_build_object('sessionId', v_session_id, 'startedAt', v_row.started_at, 'lastActivityAt', v_now);
end;
$function$;

create or replace function public.matmove_fleet_revoke_sessions(p_user_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_target uuid := coalesce(p_user_id, auth.uid());
  v_count integer;
begin
  if auth.uid() is null then raise exception 'AUTH: Sign in to MatMove Fleet.'; end if;
  if v_target <> auth.uid() and not public.matmove_fleet_owner() then
    raise exception 'FORBIDDEN: Only the Main Owner can revoke another Fleet Manager’s sessions.';
  end if;
  if v_target = auth.uid() and not public.matmove_fleet_session_valid() then
    raise exception 'SESSION_INVALID: A verified Fleet Manager session is required.';
  end if;
  update public.matmove_fleet_manager_sessions
  set revoked_at = coalesce(revoked_at, clock_timestamp())
  where user_id = v_target and revoked_at is null;
  get diagnostics v_count = row_count;
  insert into public.matmove_fleet_audit_events(fleet_id,actor_id,action,target_type,target_id,details)
  values (null,auth.uid(),'REVOKE_FLEET_MANAGER_SESSIONS','fleet_manager',v_target,
    jsonb_build_object('revokedSessions',v_count));
  return jsonb_build_object('success',true,'userId',v_target,'revokedSessions',v_count);
end;
$function$;

create or replace function public.matmove_fleet_complete_password_setup()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_count integer;
begin
  if auth.uid() is null then raise exception 'AUTH: Sign in to MatMove Fleet.'; end if;
  update public.matmove_fleet_memberships
  set requires_password_setup = false, updated_at = clock_timestamp()
  where user_id = auth.uid() and status = 'active' and requires_password_setup = true;
  get diagnostics v_count = row_count;
  if v_count = 0 then
    return jsonb_build_object('success',true,'changed',false);
  end if;
  insert into public.matmove_fleet_audit_events(fleet_id,actor_id,action,target_type,target_id,details)
  select membership.fleet_id,auth.uid(),'FLEET_MANAGER_PASSWORD_SETUP','fleet_membership',membership.id,'{}'::jsonb
  from public.matmove_fleet_memberships membership
  where membership.user_id = auth.uid() and membership.status = 'active';
  return jsonb_build_object('success',true,'changed',true);
end;
$function$;

create or replace function public.matmove_fleet_create(
  p_name text,
  p_fleet_kind text,
  p_contact_name text default null,
  p_contact_email text default null,
  p_contact_phone text default null,
  p_address text default null,
  p_city text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_fleet public.matmove_fleets%rowtype;
begin
  if not public.matmove_fleet_owner() then
    raise exception 'FORBIDDEN: Only the Main Owner can create fleet organisations.';
  end if;
  if length(btrim(coalesce(p_name,''))) not between 2 and 120 then
    raise exception 'INVALID: Enter a fleet organisation name.';
  end if;
  if p_fleet_kind not in ('internal','partner') then
    raise exception 'INVALID: Choose an internal or partner fleet.';
  end if;
  insert into public.matmove_fleets(name,fleet_kind,contact_name,contact_email,contact_phone,address,city,created_by)
  values (
    btrim(p_name),p_fleet_kind,
    nullif(btrim(p_contact_name),''),nullif(lower(btrim(p_contact_email)),''),
    nullif(btrim(p_contact_phone),''),nullif(btrim(p_address),''),nullif(btrim(p_city),''),auth.uid()
  )
  returning * into v_fleet;
  return jsonb_build_object('id',v_fleet.id,'fleetCode',v_fleet.fleet_code,'name',v_fleet.name,'fleetKind',v_fleet.fleet_kind,'status',v_fleet.status);
end;
$function$;

create or replace function public.matmove_fleet_invite_driver(
  p_fleet_id uuid,
  p_vehicle_id uuid,
  p_driver_phone text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_digits text := regexp_replace(coalesce(p_driver_phone,''),'[^0-9]','','g');
  v_matches uuid[];
  v_driver_id uuid;
  v_vehicle public.matmove_fleet_vehicles%rowtype;
  v_invite public.matmove_fleet_driver_invites%rowtype;
begin
  if not public.matmove_fleet_manager_can_access(p_fleet_id) then
    raise exception 'FORBIDDEN: You do not manage this fleet.';
  end if;
  if length(v_digits) < 8 then raise exception 'INVALID: Enter the Driver’s registered phone number.'; end if;

  select * into v_vehicle
  from public.matmove_fleet_vehicles
  where id = p_vehicle_id and fleet_id = p_fleet_id and status = 'active';
  if not found then raise exception 'NOT_FOUND: Choose an active vehicle belonging to this fleet.'; end if;

  select array_agg(candidate.id) into v_matches
  from (
    select profile.id
    from public.profiles profile
    where (profile.role = 'driver' or profile.customer_onboarding_role = 'driver')
      and profile.kyc_status = 'approved'
      and coalesce(profile.is_wallet_frozen,false) = false
      and (
        regexp_replace(coalesce(profile.phone,''),'[^0-9]','','g') = v_digits
        or regexp_replace(coalesce(profile.phone_number,''),'[^0-9]','','g') = v_digits
      )
    order by profile.created_at desc
    limit 2
  ) candidate;

  if coalesce(cardinality(v_matches),0) = 0 then
    raise exception 'NOT_FOUND: No approved MatMove Driver account matched that exact registered phone number.';
  end if;
  if cardinality(v_matches) > 1 then
    raise exception 'CONFLICT: More than one Driver account matched that phone number. Contact MatMove Support.';
  end if;
  v_driver_id := v_matches[1];

  if exists (
    select 1 from public.matmove_fleet_driver_assignments assignment
    where assignment.driver_id = v_driver_id and assignment.status = 'active'
  ) then
    raise exception 'CONFLICT: This Driver is already assigned to an active fleet. The Driver must leave that fleet before accepting another invitation.';
  end if;
  if exists (
    select 1 from public.bookings booking
    where booking.driver_id = v_driver_id and booking.status in ('accepted','in_progress')
  ) then
    raise exception 'CONFLICT: This Driver has an active trip. Invite them again after the trip is complete.';
  end if;
  if exists (
    select 1 from public.matmove_fleet_driver_invites invite
    where invite.driver_id = v_driver_id and invite.status = 'pending'
  ) then
    raise exception 'CONFLICT: This Driver already has a pending fleet invitation.';
  end if;
  if exists (
    select 1 from public.matmove_fleet_driver_assignments assignment
    where assignment.vehicle_id = p_vehicle_id and assignment.status = 'active'
  ) then
    raise exception 'CONFLICT: This vehicle already has an active Driver assignment.';
  end if;

  insert into public.matmove_fleet_driver_invites(fleet_id,driver_id,vehicle_id,driver_phone_snapshot,invited_by)
  values (p_fleet_id,v_driver_id,p_vehicle_id,p_driver_phone,auth.uid())
  returning * into v_invite;

  return jsonb_build_object('success',true,'inviteId',v_invite.id,'status',v_invite.status,
    'message','Invitation sent. The Driver must accept it in the MatMove Driver app before the vehicle is assigned.');
end;
$function$;

create or replace function public.matmove_fleet_respond_driver_invite(
  p_invite_id uuid,
  p_accept boolean,
  p_response_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_user_id uuid := auth.uid();
  v_invite public.matmove_fleet_driver_invites%rowtype;
  v_vehicle public.matmove_fleet_vehicles%rowtype;
  v_assignment public.matmove_fleet_driver_assignments%rowtype;
  v_profile public.profiles%rowtype;
begin
  if v_user_id is null then raise exception 'AUTH: Sign in to MatMove Driver.'; end if;
  select * into v_invite
  from public.matmove_fleet_driver_invites
  where id = p_invite_id and driver_id = v_user_id
  for update;
  if not found or v_invite.status <> 'pending' then
    raise exception 'NOT_FOUND: This fleet invitation is no longer available.';
  end if;
  if v_invite.created_at < now() - interval '14 days' then
    update public.matmove_fleet_driver_invites
    set status='expired',responded_at=now()
    where id=v_invite.id;
    raise exception 'EXPIRED: This fleet invitation has expired. Ask the fleet manager to send a new one.';
  end if;

  if not p_accept then
    update public.matmove_fleet_driver_invites
    set status='rejected',responded_at=now(),response_note=left(nullif(btrim(p_response_note),''),300)
    where id=v_invite.id;
    insert into public.matmove_fleet_audit_events(fleet_id,actor_id,action,target_type,target_id,details)
    values (v_invite.fleet_id,v_user_id,'DRIVER_REJECTED_FLEET_INVITE','fleet_invite',v_invite.id,'{}'::jsonb);
    return jsonb_build_object('success',true,'status','rejected');
  end if;

  select * into v_profile from public.profiles where id=v_user_id;
  if not found or not (v_profile.role='driver' or v_profile.customer_onboarding_role='driver')
     or v_profile.kyc_status is distinct from 'approved'
     or coalesce(v_profile.is_wallet_frozen,false) then
    raise exception 'FORBIDDEN: Your Driver verification or account status no longer allows fleet assignment.';
  end if;
  if exists (
    select 1 from public.matmove_fleet_driver_assignments assignment
    where assignment.driver_id=v_user_id and assignment.status='active'
  ) then
    raise exception 'CONFLICT: You are already assigned to an active fleet.';
  end if;
  if exists (
    select 1 from public.bookings booking
    where booking.driver_id=v_user_id and booking.status in ('accepted','in_progress')
  ) then
    raise exception 'CONFLICT: Complete your active trip before accepting a fleet assignment.';
  end if;
  select * into v_vehicle
  from public.matmove_fleet_vehicles
  where id=v_invite.vehicle_id and fleet_id=v_invite.fleet_id and status='active';
  if not found then raise exception 'NOT_FOUND: The fleet vehicle is no longer available.'; end if;
  if exists (
    select 1 from public.matmove_fleet_driver_assignments assignment
    where assignment.vehicle_id=v_vehicle.id and assignment.status='active'
  ) then
    raise exception 'CONFLICT: This fleet vehicle has already been assigned to another Driver.';
  end if;

  insert into public.matmove_fleet_driver_assignments(
    fleet_id,driver_id,vehicle_id,invite_id,status,invited_by,accepted_at,starts_at
  )
  values (v_invite.fleet_id,v_user_id,v_vehicle.id,v_invite.id,'active',v_invite.invited_by,now(),now())
  returning * into v_assignment;

  update public.matmove_fleet_driver_invites
  set status='accepted',responded_at=now(),response_note=left(nullif(btrim(p_response_note),''),300)
  where id=v_invite.id;

  insert into public.matmove_fleet_audit_events(fleet_id,actor_id,action,target_type,target_id,details)
  values (v_invite.fleet_id,v_user_id,'DRIVER_ACCEPTED_FLEET_INVITE','fleet_driver_assignment',v_assignment.id,
    jsonb_build_object('vehicleId',v_vehicle.id));

  return jsonb_build_object('success',true,'status','accepted','assignmentId',v_assignment.id);
end;
$function$;

create or replace function public.matmove_fleet_end_driver_assignment(
  p_assignment_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_assignment public.matmove_fleet_driver_assignments%rowtype;
begin
  select * into v_assignment
  from public.matmove_fleet_driver_assignments
  where id=p_assignment_id and status='active'
  for update;
  if not found then raise exception 'NOT_FOUND: Active fleet assignment not found.'; end if;
  if not public.matmove_fleet_manager_can_access(v_assignment.fleet_id) then
    raise exception 'FORBIDDEN: You do not manage this fleet.';
  end if;
  if exists (
    select 1 from public.bookings booking
    where booking.driver_id=v_assignment.driver_id and booking.status in ('accepted','in_progress')
  ) then
    raise exception 'CONFLICT: This Driver has an active trip. End the fleet assignment after the trip is complete.';
  end if;
  update public.matmove_fleet_driver_assignments
  set status='ended',ends_at=now(),ended_by=auth.uid(),end_reason=left(nullif(btrim(p_reason),''),300)
  where id=v_assignment.id;
  insert into public.matmove_fleet_audit_events(fleet_id,actor_id,action,target_type,target_id,details)
  values (v_assignment.fleet_id,auth.uid(),'DRIVER_UNASSIGNED','fleet_driver_assignment',v_assignment.id,
    jsonb_build_object('driverId',v_assignment.driver_id,'vehicleId',v_assignment.vehicle_id,'reason',left(nullif(btrim(p_reason),''),300)));
  return jsonb_build_object('success',true,'assignmentId',v_assignment.id,'status','ended');
end;
$function$;

create or replace function public.matmove_fleet_driver_workspace()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_user_id uuid := auth.uid();
  v_current jsonb;
  v_pending jsonb;
begin
  if v_user_id is null then raise exception 'AUTH: Sign in to MatMove.'; end if;

  select jsonb_build_object(
    'assignmentId',assignment.id,
    'fleetId',fleet.id,
    'fleetName',fleet.name,
    'fleetKind',fleet.fleet_kind,
    'vehicleId',vehicle.id,
    'registrationNumber',vehicle.registration_number,
    'vehicleType',vehicle.vehicle_type,
    'make',vehicle.make,
    'model',vehicle.model,
    'colour',vehicle.colour,
    'status',assignment.status,
    'assignedAt',assignment.starts_at
  )
  into v_current
  from public.matmove_fleet_driver_assignments assignment
  join public.matmove_fleets fleet on fleet.id=assignment.fleet_id and fleet.status='active'
  join public.matmove_fleet_vehicles vehicle on vehicle.id=assignment.vehicle_id
  where assignment.driver_id=v_user_id and assignment.status='active'
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'inviteId',invite.id,
    'fleetId',fleet.id,
    'fleetName',fleet.name,
    'vehicleId',vehicle.id,
    'registrationNumber',vehicle.registration_number,
    'vehicleType',vehicle.vehicle_type,
    'make',vehicle.make,
    'model',vehicle.model,
    'invitedAt',invite.created_at,
    'expiresAt',invite.created_at + interval '14 days'
  ) order by invite.created_at desc),'[]'::jsonb)
  into v_pending
  from public.matmove_fleet_driver_invites invite
  join public.matmove_fleets fleet on fleet.id=invite.fleet_id and fleet.status='active'
  join public.matmove_fleet_vehicles vehicle on vehicle.id=invite.vehicle_id and vehicle.status='active'
  where invite.driver_id=v_user_id and invite.status='pending'
    and invite.created_at >= now()-interval '14 days';

  return jsonb_build_object('currentAssignment',v_current,'pendingInvites',v_pending);
end;
$function$;

create or replace function public.matmove_fleet_dashboard(p_fleet_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_start timestamptz := (date_trunc('day', now() at time zone 'Africa/Freetown') at time zone 'Africa/Freetown');
  v_result jsonb;
begin
  if not public.matmove_fleet_manager_can_access(p_fleet_id) then
    raise exception 'FORBIDDEN: You do not have access to this fleet.';
  end if;
  select jsonb_build_object(
    'vehicles', (select count(*) from public.matmove_fleet_vehicles vehicle where vehicle.fleet_id=p_fleet_id and vehicle.status<>'retired'),
    'activeVehicles', (select count(*) from public.matmove_fleet_vehicles vehicle where vehicle.fleet_id=p_fleet_id and vehicle.status='active'),
    'maintenanceVehicles', (select count(*) from public.matmove_fleet_vehicles vehicle where vehicle.fleet_id=p_fleet_id and vehicle.status='maintenance'),
    'drivers', (select count(*) from public.matmove_fleet_driver_assignments assignment where assignment.fleet_id=p_fleet_id and assignment.status='active'),
    'onlineDrivers', (
      select count(*) from public.matmove_fleet_driver_assignments assignment
      join public.matmove_driver_presence presence on presence.driver_id=assignment.driver_id
      where assignment.fleet_id=p_fleet_id and assignment.status='active'
        and presence.is_online=true and presence.last_seen_at>now()-interval '45 seconds'
    ),
    'activeTrips', (
      select count(*) from public.matmove_fleet_trip_links link
      join public.bookings booking on booking.id=link.booking_id
      where link.fleet_id=p_fleet_id and link.is_current=true
        and booking.status in ('accepted','in_progress')
    ),
    'tripsToday', (
      select count(distinct link.booking_id) from public.matmove_fleet_trip_links link
      join public.bookings booking on booking.id=link.booking_id
      where link.fleet_id=p_fleet_id and booking.created_at>=v_start
    ),
    'completedToday', (
      select count(distinct link.booking_id) from public.matmove_fleet_trip_links link
      join public.bookings booking on booking.id=link.booking_id
      where link.fleet_id=p_fleet_id and booking.status='completed'
        and booking.completed_at>=v_start
    ),
    'driverEarningsTodaySle', (
      coalesce((select sum(payment.driver_minor)::numeric/100
        from public.matmove_fleet_trip_links link
        join public.bookings booking on booking.id=link.booking_id
        join public.ride_payments payment on payment.booking_id=booking.id and payment.driver_id=link.driver_id
        where link.fleet_id=p_fleet_id and link.is_current=true and booking.status='completed'
          and booking.completed_at>=v_start and payment.state='released'),0)
      +
      coalesce((select sum(payment.driver_cash_minor)::numeric/100
        from public.matmove_fleet_trip_links link
        join public.bookings booking on booking.id=link.booking_id
        join public.matmove_cash_ride_payments payment on payment.booking_id=booking.id and payment.driver_id=link.driver_id
        where link.fleet_id=p_fleet_id and link.is_current=true and booking.status='completed'
          and booking.completed_at>=v_start and payment.status='settled' and payment.currency='SLE'),0)
    )
  ) into v_result;
  return v_result;
end;
$function$;

create or replace function public.matmove_fleet_driver_status(p_fleet_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_result jsonb;
begin
  if not public.matmove_fleet_manager_can_access(p_fleet_id) then
    raise exception 'FORBIDDEN: You do not have access to this fleet.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'assignmentId',assignment.id,
    'driverId',profile.id,
    'name',coalesce(nullif(profile.full_name,''),trim(concat_ws(' ',profile.first_name,profile.last_name))),
    'phone',coalesce(profile.phone,profile.phone_number),
    'kycStatus',profile.kyc_status,
    'vehicleType',vehicle.vehicle_type,
    'registrationNumber',vehicle.registration_number,
    'vehicleMake',vehicle.make,
    'vehicleModel',vehicle.model,
    'vehicleStatus',vehicle.status,
    'isOnline',coalesce(presence.is_online and presence.last_seen_at>now()-interval '45 seconds',false),
    'lastSeenAt',presence.last_seen_at,
    'latitude',case when presence.is_online and presence.last_seen_at>now()-interval '45 seconds' then presence.latitude else null end,
    'longitude',case when presence.is_online and presence.last_seen_at>now()-interval '45 seconds' then presence.longitude else null end,
    'accuracyMetres',case when presence.is_online and presence.last_seen_at>now()-interval '45 seconds' then presence.accuracy_m else null end,
    'activeBookingId',(select booking.id from public.bookings booking
       where booking.driver_id=profile.id and booking.status in ('accepted','in_progress')
       order by booking.accepted_at desc nulls last limit 1)
  ) order by profile.full_name),'[]'::jsonb)
  into v_result
  from public.matmove_fleet_driver_assignments assignment
  join public.profiles profile on profile.id=assignment.driver_id
  join public.matmove_fleet_vehicles vehicle on vehicle.id=assignment.vehicle_id
  left join public.matmove_driver_presence presence on presence.driver_id=assignment.driver_id
  where assignment.fleet_id=p_fleet_id and assignment.status='active';
  return v_result;
end;
$function$;

create or replace function public.matmove_fleet_trips(p_fleet_id uuid,p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_result jsonb;
begin
  if not public.matmove_fleet_manager_can_access(p_fleet_id) then
    raise exception 'FORBIDDEN: You do not have access to this fleet.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'bookingId',booking.id,
    'driverId',link.driver_id,
    'driverName',coalesce(nullif(profile.full_name,''),trim(concat_ws(' ',profile.first_name,profile.last_name))),
    'vehicleId',link.vehicle_id,
    'registrationNumber',vehicle.registration_number,
    'vehicleType',vehicle.vehicle_type,
    'serviceType',booking.service_type,
    'pickup',booking.pickup_location,
    'destination',booking.destination_location,
    'status',booking.status,
    'createdAt',booking.created_at,
    'acceptedAt',booking.accepted_at,
    'completedAt',booking.completed_at,
    'fareSle',booking.fare_amount,
    'driverEarningsSle',case
      when digital.state='released' then coalesce(digital.driver_minor,0)::numeric/100
      when cash.status='settled' and cash.currency='SLE' then coalesce(cash.driver_cash_minor,0)::numeric/100
      else null
    end,
    'paymentMethod',booking.payment_method
  ) order by booking.created_at desc),'[]'::jsonb)
  into v_result
  from (
    select * from public.matmove_fleet_trip_links
    where fleet_id=p_fleet_id
    order by linked_at desc
    limit greatest(1,least(coalesce(p_limit,100),250))
  ) link
  join public.bookings booking on booking.id=link.booking_id
  join public.profiles profile on profile.id=link.driver_id
  join public.matmove_fleet_vehicles vehicle on vehicle.id=link.vehicle_id
  left join public.ride_payments digital on digital.booking_id=booking.id and digital.driver_id=link.driver_id
  left join public.matmove_cash_ride_payments cash on cash.booking_id=booking.id and cash.driver_id=link.driver_id;
  return v_result;
end;
$function$;

-- Driver status and fleet attribution are captured only after a driver assignment
-- has been accepted. Previous completed bookings are deliberately not backfilled.
create schema if not exists private;

create or replace function private.matmove_fleet_capture_booking_assignment()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_assignment public.matmove_fleet_driver_assignments%rowtype;
begin
  if tg_op='UPDATE' and old.driver_id is distinct from new.driver_id then
    update public.matmove_fleet_trip_links
    set is_current=false,updated_at=now()
    where booking_id=new.id and driver_id=old.driver_id and is_current=true;
  end if;

  if new.driver_id is null
     or new.status not in ('accepted','in_progress','completed','cancelled')
     or new.accepted_at is null then
    return new;
  end if;

  select * into v_assignment
  from public.matmove_fleet_driver_assignments assignment
  where assignment.driver_id=new.driver_id
    and assignment.status='active'
    and assignment.starts_at<=new.accepted_at
  order by assignment.starts_at desc
  limit 1;

  if not found then return new; end if;

  update public.matmove_fleet_trip_links
  set is_current=false,updated_at=now()
  where booking_id=new.id and driver_id<>new.driver_id and is_current=true;

  insert into public.matmove_fleet_trip_links(
    booking_id,fleet_id,driver_id,vehicle_id,driver_assignment_id,is_current,booking_status
  )
  values(
    new.id,v_assignment.fleet_id,new.driver_id,v_assignment.vehicle_id,v_assignment.id,true,new.status
  )
  on conflict (booking_id,driver_id) do update
  set fleet_id=excluded.fleet_id,
      vehicle_id=excluded.vehicle_id,
      driver_assignment_id=excluded.driver_assignment_id,
      is_current=true,
      booking_status=excluded.booking_status,
      updated_at=now();

  return new;
end;
$function$;

drop trigger if exists matmove_fleet_capture_booking_assignment on public.bookings;
create trigger matmove_fleet_capture_booking_assignment
after insert or update of driver_id,status,accepted_at on public.bookings
for each row execute function private.matmove_fleet_capture_booking_assignment();

create or replace function private.matmove_fleet_membership_session_revocation()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_user_id uuid;
begin
  if tg_op='DELETE' then
    v_user_id := old.user_id;
  else
    v_user_id := new.user_id;
  end if;
  if tg_op='DELETE' then
    if not exists (
      select 1 from public.matmove_fleet_memberships membership
      where membership.user_id=v_user_id and membership.status='active'
    ) then
      update public.matmove_fleet_manager_sessions
      set revoked_at=coalesce(revoked_at,clock_timestamp())
      where user_id=v_user_id and revoked_at is null;
    end if;
    return old;
  end if;
  if new.status<>'active' and not exists (
    select 1 from public.matmove_fleet_memberships membership
    where membership.user_id=v_user_id and membership.status='active'
  ) then
    update public.matmove_fleet_manager_sessions
    set revoked_at=coalesce(revoked_at,clock_timestamp())
    where user_id=v_user_id and revoked_at is null;
  end if;
  return new;
end;
$function$;

drop trigger if exists matmove_fleet_membership_session_revocation on public.matmove_fleet_memberships;
create trigger matmove_fleet_membership_session_revocation
after update of status or delete on public.matmove_fleet_memberships
for each row execute function private.matmove_fleet_membership_session_revocation();

create or replace function private.matmove_fleet_audit_capture()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_row jsonb;
  v_fleet_id uuid;
  v_target_id uuid;
  v_actor_id uuid;
  v_operation text := lower(tg_op);
begin
  -- Service-role API changes have no end-user JWT actor. Those paths write an
  -- explicit audit row with the verified owner ID after the mutation succeeds.
  if auth.uid() is null then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if tg_op='DELETE' then
    v_row := to_jsonb(old);
  else
    v_row := to_jsonb(new);
  end if;
  v_target_id := nullif(v_row->>'id','')::uuid;
  v_fleet_id := nullif(v_row->>'fleet_id','')::uuid;
  v_actor_id := auth.uid();
  if tg_table_name='matmove_fleets' then v_fleet_id:=v_target_id; end if;
  insert into public.matmove_fleet_audit_events(fleet_id,actor_id,action,target_type,target_id,details)
  values(
    v_fleet_id,v_actor_id,'FLEET_'||upper(v_operation)||'_'||upper(tg_table_name),
    tg_table_name,v_target_id,
    jsonb_build_object(
      'status',v_row->>'status',
      'fleetKind',v_row->>'fleet_kind',
      'role',v_row->>'role',
      'vehicleId',v_row->>'vehicle_id',
      'driverId',v_row->>'driver_id'
    )
  );
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$function$;

drop trigger if exists matmove_fleet_audit_capture on public.matmove_fleets;
create trigger matmove_fleet_audit_capture after insert or update or delete on public.matmove_fleets
for each row execute function private.matmove_fleet_audit_capture();

drop trigger if exists matmove_fleet_vehicle_audit_capture on public.matmove_fleet_vehicles;
create trigger matmove_fleet_vehicle_audit_capture after insert or update or delete on public.matmove_fleet_vehicles
for each row execute function private.matmove_fleet_audit_capture();

drop trigger if exists matmove_fleet_membership_audit_capture on public.matmove_fleet_memberships;
create trigger matmove_fleet_membership_audit_capture after insert or update or delete on public.matmove_fleet_memberships
for each row execute function private.matmove_fleet_audit_capture();

drop trigger if exists matmove_fleet_driver_invite_audit_capture on public.matmove_fleet_driver_invites;
create trigger matmove_fleet_driver_invite_audit_capture after insert or update or delete on public.matmove_fleet_driver_invites
for each row execute function private.matmove_fleet_audit_capture();

drop trigger if exists matmove_fleet_driver_assignment_audit_capture on public.matmove_fleet_driver_assignments;
create trigger matmove_fleet_driver_assignment_audit_capture after insert or update or delete on public.matmove_fleet_driver_assignments
for each row execute function private.matmove_fleet_audit_capture();

-- Data boundaries. A Fleet Manager may only read records for active memberships
-- and every partner API call must also present a live AAL2/TOTP session.
alter table public.matmove_fleets enable row level security;
alter table public.matmove_fleet_memberships enable row level security;
alter table public.matmove_fleet_vehicles enable row level security;
alter table public.matmove_fleet_driver_invites enable row level security;
alter table public.matmove_fleet_driver_assignments enable row level security;
alter table public.matmove_fleet_trip_links enable row level security;
alter table public.matmove_fleet_manager_sessions enable row level security;
alter table public.matmove_fleet_audit_events enable row level security;

drop policy if exists matmove_fleets_select on public.matmove_fleets;
create policy matmove_fleets_select on public.matmove_fleets
for select to authenticated
using (
  public.matmove_fleet_owner()
  or (
    public.matmove_fleet_session_valid()
    and exists (
      select 1 from public.matmove_fleet_memberships membership
      where membership.fleet_id=matmove_fleets.id
        and membership.user_id=(select auth.uid())
        and membership.status='active'
    )
  )
);

drop policy if exists matmove_fleets_owner_insert on public.matmove_fleets;
create policy matmove_fleets_owner_insert on public.matmove_fleets
for insert to authenticated
with check (public.matmove_fleet_owner() and created_by=(select auth.uid()));

drop policy if exists matmove_fleets_owner_update on public.matmove_fleets;
create policy matmove_fleets_owner_update on public.matmove_fleets
for update to authenticated
using (public.matmove_fleet_owner())
with check (public.matmove_fleet_owner());

-- Fleet organisations are suspended or closed instead of hard-deleted so that
-- assignments and historical fleet trip links are never cascaded away.

drop policy if exists matmove_fleet_memberships_select on public.matmove_fleet_memberships;
create policy matmove_fleet_memberships_select on public.matmove_fleet_memberships
for select to authenticated
using (
  public.matmove_fleet_owner()
  or (user_id=(select auth.uid()) and public.matmove_fleet_session_valid())
);

drop policy if exists matmove_fleet_vehicles_select on public.matmove_fleet_vehicles;
create policy matmove_fleet_vehicles_select on public.matmove_fleet_vehicles
for select to authenticated
using (
  public.matmove_fleet_owner()
  or (
    public.matmove_fleet_session_valid()
    and exists (
      select 1 from public.matmove_fleet_memberships membership
      where membership.fleet_id=matmove_fleet_vehicles.fleet_id
        and membership.user_id=(select auth.uid())
        and membership.status='active'
    )
  )
);

drop policy if exists matmove_fleet_vehicles_manager_insert on public.matmove_fleet_vehicles;
create policy matmove_fleet_vehicles_manager_insert on public.matmove_fleet_vehicles
for insert to authenticated
with check (
  created_by=(select auth.uid())
  and (
    public.matmove_fleet_owner()
    or (
      public.matmove_fleet_session_valid()
      and exists (
        select 1 from public.matmove_fleet_memberships membership
        where membership.fleet_id=matmove_fleet_vehicles.fleet_id
          and membership.user_id=(select auth.uid())
          and membership.status='active'
      )
    )
  )
);

drop policy if exists matmove_fleet_vehicles_manager_update on public.matmove_fleet_vehicles;
create policy matmove_fleet_vehicles_manager_update on public.matmove_fleet_vehicles
for update to authenticated
using (
  public.matmove_fleet_owner()
  or (
    public.matmove_fleet_session_valid()
    and exists (
      select 1 from public.matmove_fleet_memberships membership
      where membership.fleet_id=matmove_fleet_vehicles.fleet_id
        and membership.user_id=(select auth.uid())
        and membership.status='active'
    )
  )
)
with check (
  public.matmove_fleet_owner()
  or (
    public.matmove_fleet_session_valid()
    and exists (
      select 1 from public.matmove_fleet_memberships membership
      where membership.fleet_id=matmove_fleet_vehicles.fleet_id
        and membership.user_id=(select auth.uid())
        and membership.status='active'
    )
  )
);

drop policy if exists matmove_fleet_vehicles_manager_delete on public.matmove_fleet_vehicles;
create policy matmove_fleet_vehicles_manager_delete on public.matmove_fleet_vehicles
for delete to authenticated
using (
  public.matmove_fleet_owner()
  or (
    public.matmove_fleet_session_valid()
    and exists (
      select 1 from public.matmove_fleet_memberships membership
      where membership.fleet_id=matmove_fleet_vehicles.fleet_id
        and membership.user_id=(select auth.uid())
        and membership.status='active'
    )
  )
);

drop policy if exists matmove_fleet_driver_invites_select on public.matmove_fleet_driver_invites;
create policy matmove_fleet_driver_invites_select on public.matmove_fleet_driver_invites
for select to authenticated
using (
  public.matmove_fleet_owner()
  or (
    public.matmove_fleet_session_valid()
    and exists (
      select 1 from public.matmove_fleet_memberships membership
      where membership.fleet_id=matmove_fleet_driver_invites.fleet_id
        and membership.user_id=(select auth.uid())
        and membership.status='active'
    )
  )
);

drop policy if exists matmove_fleet_driver_assignments_select on public.matmove_fleet_driver_assignments;
create policy matmove_fleet_driver_assignments_select on public.matmove_fleet_driver_assignments
for select to authenticated
using (
  public.matmove_fleet_owner()
  or (
    public.matmove_fleet_session_valid()
    and exists (
      select 1 from public.matmove_fleet_memberships membership
      where membership.fleet_id=matmove_fleet_driver_assignments.fleet_id
        and membership.user_id=(select auth.uid())
        and membership.status='active'
    )
  )
);

drop policy if exists matmove_fleet_trip_links_select on public.matmove_fleet_trip_links;
create policy matmove_fleet_trip_links_select on public.matmove_fleet_trip_links
for select to authenticated
using (
  public.matmove_fleet_owner()
  or (
    public.matmove_fleet_session_valid()
    and exists (
      select 1 from public.matmove_fleet_memberships membership
      where membership.fleet_id=matmove_fleet_trip_links.fleet_id
        and membership.user_id=(select auth.uid())
        and membership.status='active'
    )
  )
);

drop policy if exists matmove_fleet_audit_events_select on public.matmove_fleet_audit_events;
create policy matmove_fleet_audit_events_select on public.matmove_fleet_audit_events
for select to authenticated
using (
  public.matmove_fleet_owner()
  or (
    fleet_id is not null
    and public.matmove_fleet_session_valid()
    and exists (
      select 1 from public.matmove_fleet_memberships membership
      where membership.fleet_id=matmove_fleet_audit_events.fleet_id
        and membership.user_id=(select auth.uid())
        and membership.status='active'
    )
  )
);

-- RLS does not allow a Fleet Manager to query full profiles or stale GPS values.
-- These RPCs return only the minimal driver, vehicle and location fields needed
-- for their own assigned fleet.

create or replace function public.matmove_fleet_driver_status(p_fleet_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_result jsonb;
begin
  if not public.matmove_fleet_manager_can_access(p_fleet_id) then
    raise exception 'FORBIDDEN: You do not have access to this fleet.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'assignmentId',assignment.id,
    'driverId',profile.id,
    'name',coalesce(nullif(profile.full_name,''),trim(concat_ws(' ',profile.first_name,profile.last_name))),
    'phone',coalesce(profile.phone,profile.phone_number),
    'kycStatus',profile.kyc_status,
    'vehicleType',vehicle.vehicle_type,
    'registrationNumber',vehicle.registration_number,
    'vehicleMake',vehicle.make,
    'vehicleModel',vehicle.model,
    'vehicleStatus',vehicle.status,
    'isOnline',coalesce(presence.is_online and presence.last_seen_at>now()-interval '45 seconds',false),
    'lastSeenAt',presence.last_seen_at,
    'latitude',case when presence.is_online and presence.last_seen_at>now()-interval '45 seconds' then presence.latitude else null end,
    'longitude',case when presence.is_online and presence.last_seen_at>now()-interval '45 seconds' then presence.longitude else null end,
    'accuracyMetres',case when presence.is_online and presence.last_seen_at>now()-interval '45 seconds' then presence.accuracy_m else null end,
    'activeBookingId',(select booking.id from public.bookings booking
       where booking.driver_id=profile.id and booking.status in ('accepted','in_progress')
       order by booking.accepted_at desc nulls last limit 1)
  ) order by profile.full_name),'[]'::jsonb)
  into v_result
  from public.matmove_fleet_driver_assignments assignment
  join public.profiles profile on profile.id=assignment.driver_id
  join public.matmove_fleet_vehicles vehicle on vehicle.id=assignment.vehicle_id
  left join public.matmove_driver_presence presence on presence.driver_id=assignment.driver_id
  where assignment.fleet_id=p_fleet_id and assignment.status='active';
  return v_result;
end;
$function$;

create or replace function public.matmove_fleet_trips(p_fleet_id uuid,p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_result jsonb;
begin
  if not public.matmove_fleet_manager_can_access(p_fleet_id) then
    raise exception 'FORBIDDEN: You do not have access to this fleet.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'bookingId',booking.id,
    'driverId',link.driver_id,
    'driverName',coalesce(nullif(profile.full_name,''),trim(concat_ws(' ',profile.first_name,profile.last_name))),
    'vehicleId',link.vehicle_id,
    'registrationNumber',vehicle.registration_number,
    'vehicleType',vehicle.vehicle_type,
    'serviceType',booking.service_type,
    'pickup',booking.pickup_location,
    'destination',booking.destination_location,
    'status',booking.status,
    'createdAt',booking.created_at,
    'acceptedAt',booking.accepted_at,
    'completedAt',booking.completed_at,
    'fareSle',booking.fare_amount,
    'driverEarningsSle',case
      when digital.state='released' then coalesce(digital.driver_minor,0)::numeric/100
      when cash.status='settled' and cash.currency='SLE' then coalesce(cash.driver_cash_minor,0)::numeric/100
      else null
    end,
    'paymentMethod',booking.payment_method
  ) order by booking.created_at desc),'[]'::jsonb)
  into v_result
  from (
    select * from public.matmove_fleet_trip_links
    where fleet_id=p_fleet_id
    order by linked_at desc
    limit greatest(1,least(coalesce(p_limit,100),250))
  ) link
  join public.bookings booking on booking.id=link.booking_id
  join public.profiles profile on profile.id=link.driver_id
  join public.matmove_fleet_vehicles vehicle on vehicle.id=link.vehicle_id
  left join public.ride_payments digital on digital.booking_id=booking.id and digital.driver_id=link.driver_id
  left join public.matmove_cash_ride_payments cash on cash.booking_id=booking.id and cash.driver_id=link.driver_id;
  return v_result;
end;
$function$;

create or replace function public.matmove_fleet_dashboard(p_fleet_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_start timestamptz := (date_trunc('day', now() at time zone 'Africa/Freetown') at time zone 'Africa/Freetown');
  v_result jsonb;
begin
  if not public.matmove_fleet_manager_can_access(p_fleet_id) then
    raise exception 'FORBIDDEN: You do not have access to this fleet.';
  end if;
  select jsonb_build_object(
    'vehicles', (select count(*) from public.matmove_fleet_vehicles vehicle where vehicle.fleet_id=p_fleet_id and vehicle.status<>'retired'),
    'activeVehicles', (select count(*) from public.matmove_fleet_vehicles vehicle where vehicle.fleet_id=p_fleet_id and vehicle.status='active'),
    'maintenanceVehicles', (select count(*) from public.matmove_fleet_vehicles vehicle where vehicle.fleet_id=p_fleet_id and vehicle.status='maintenance'),
    'drivers', (select count(*) from public.matmove_fleet_driver_assignments assignment where assignment.fleet_id=p_fleet_id and assignment.status='active'),
    'onlineDrivers', (
      select count(*) from public.matmove_fleet_driver_assignments assignment
      join public.matmove_driver_presence presence on presence.driver_id=assignment.driver_id
      where assignment.fleet_id=p_fleet_id and assignment.status='active'
        and presence.is_online=true and presence.last_seen_at>now()-interval '45 seconds'
    ),
    'activeTrips', (
      select count(*) from public.matmove_fleet_trip_links link
      join public.bookings booking on booking.id=link.booking_id
      where link.fleet_id=p_fleet_id and link.is_current=true
        and booking.status in ('accepted','in_progress')
    ),
    'tripsToday', (
      select count(distinct link.booking_id) from public.matmove_fleet_trip_links link
      join public.bookings booking on booking.id=link.booking_id
      where link.fleet_id=p_fleet_id and booking.created_at>=v_start
    ),
    'completedToday', (
      select count(distinct link.booking_id) from public.matmove_fleet_trip_links link
      join public.bookings booking on booking.id=link.booking_id
      where link.fleet_id=p_fleet_id and booking.status='completed'
        and booking.completed_at>=v_start
    ),
    'driverEarningsTodaySle', (
      coalesce((select sum(payment.driver_minor)::numeric/100
        from public.matmove_fleet_trip_links link
        join public.bookings booking on booking.id=link.booking_id
        join public.ride_payments payment on payment.booking_id=booking.id and payment.driver_id=link.driver_id
        where link.fleet_id=p_fleet_id and link.is_current=true and booking.status='completed'
          and booking.completed_at>=v_start and payment.state='released'),0)
      +
      coalesce((select sum(payment.driver_cash_minor)::numeric/100
        from public.matmove_fleet_trip_links link
        join public.bookings booking on booking.id=link.booking_id
        join public.matmove_cash_ride_payments payment on payment.booking_id=booking.id and payment.driver_id=link.driver_id
        where link.fleet_id=p_fleet_id and link.is_current=true and booking.status='completed'
          and booking.completed_at>=v_start and payment.status='settled' and payment.currency='SLE'),0)
    )
  ) into v_result;
  return v_result;
end;
$function$;

create or replace function public.matmove_fleet_driver_workspace()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_user_id uuid := auth.uid();
  v_current jsonb;
  v_pending jsonb;
begin
  if v_user_id is null then raise exception 'AUTH: Sign in to MatMove.'; end if;
  select jsonb_build_object(
    'assignmentId',assignment.id,
    'fleetId',fleet.id,
    'fleetName',fleet.name,
    'fleetKind',fleet.fleet_kind,
    'vehicleId',vehicle.id,
    'registrationNumber',vehicle.registration_number,
    'vehicleType',vehicle.vehicle_type,
    'make',vehicle.make,
    'model',vehicle.model,
    'colour',vehicle.colour,
    'status',assignment.status,
    'assignedAt',assignment.starts_at
  )
  into v_current
  from public.matmove_fleet_driver_assignments assignment
  join public.matmove_fleets fleet on fleet.id=assignment.fleet_id and fleet.status='active'
  join public.matmove_fleet_vehicles vehicle on vehicle.id=assignment.vehicle_id
  where assignment.driver_id=v_user_id and assignment.status='active'
  limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'inviteId',invite.id,
    'fleetId',fleet.id,
    'fleetName',fleet.name,
    'vehicleId',vehicle.id,
    'registrationNumber',vehicle.registration_number,
    'vehicleType',vehicle.vehicle_type,
    'make',vehicle.make,
    'model',vehicle.model,
    'invitedAt',invite.created_at,
    'expiresAt',invite.created_at + interval '14 days'
  ) order by invite.created_at desc),'[]'::jsonb)
  into v_pending
  from public.matmove_fleet_driver_invites invite
  join public.matmove_fleets fleet on fleet.id=invite.fleet_id and fleet.status='active'
  join public.matmove_fleet_vehicles vehicle on vehicle.id=invite.vehicle_id and vehicle.status='active'
  where invite.driver_id=v_user_id and invite.status='pending'
    and invite.created_at>=now()-interval '14 days';

  return jsonb_build_object('currentAssignment',v_current,'pendingInvites',v_pending);
end;
$function$;

create or replace function public.matmove_fleet_respond_driver_invite(
  p_invite_id uuid,p_accept boolean,p_response_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_user_id uuid := auth.uid();
  v_invite public.matmove_fleet_driver_invites%rowtype;
  v_vehicle public.matmove_fleet_vehicles%rowtype;
  v_assignment public.matmove_fleet_driver_assignments%rowtype;
  v_profile public.profiles%rowtype;
begin
  if v_user_id is null then raise exception 'AUTH: Sign in to MatMove Driver.'; end if;
  select * into v_invite
  from public.matmove_fleet_driver_invites
  where id=p_invite_id and driver_id=v_user_id
  for update;
  if not found or v_invite.status<>'pending' then
    raise exception 'NOT_FOUND: This fleet invitation is no longer available.';
  end if;
  if v_invite.created_at < now()-interval '14 days' then
    update public.matmove_fleet_driver_invites set status='expired',responded_at=now() where id=v_invite.id;
    raise exception 'EXPIRED: This fleet invitation has expired. Ask the fleet manager to send a new one.';
  end if;
  if not p_accept then
    update public.matmove_fleet_driver_invites
      set status='rejected',responded_at=now(),response_note=left(nullif(btrim(p_response_note),''),300)
      where id=v_invite.id;
    return jsonb_build_object('success',true,'status','rejected');
  end if;

  select * into v_profile from public.profiles where id=v_user_id;
  if not found or not (v_profile.role='driver' or v_profile.customer_onboarding_role='driver')
     or v_profile.kyc_status is distinct from 'approved'
     or coalesce(v_profile.is_wallet_frozen,false) then
    raise exception 'FORBIDDEN: Your Driver verification or account status no longer allows fleet assignment.';
  end if;
  if exists(select 1 from public.matmove_fleet_driver_assignments a where a.driver_id=v_user_id and a.status='active') then
    raise exception 'CONFLICT: You are already assigned to an active fleet.';
  end if;

  select * into v_vehicle from public.matmove_fleet_vehicles
  where id=v_invite.vehicle_id and fleet_id=v_invite.fleet_id and status='active';
  if not found then raise exception 'NOT_FOUND: The fleet vehicle is no longer available.'; end if;
  if exists(select 1 from public.matmove_fleet_driver_assignments a where a.vehicle_id=v_vehicle.id and a.status='active') then
    raise exception 'CONFLICT: This fleet vehicle has already been assigned to another Driver.';
  end if;

  insert into public.matmove_fleet_driver_assignments(fleet_id,driver_id,vehicle_id,invite_id,status,invited_by,accepted_at,starts_at)
  values(v_invite.fleet_id,v_user_id,v_vehicle.id,v_invite.id,'active',v_invite.invited_by,now(),now())
  returning * into v_assignment;

  update public.matmove_fleet_driver_invites
  set status='accepted',responded_at=now(),response_note=left(nullif(btrim(p_response_note),''),300)
  where id=v_invite.id;

  insert into public.matmove_fleet_audit_events(fleet_id,actor_id,action,target_type,target_id,details)
  values(v_invite.fleet_id,v_user_id,'DRIVER_ACCEPTED_FLEET_INVITE','fleet_driver_assignment',v_assignment.id,
    jsonb_build_object('vehicleId',v_vehicle.id));

  return jsonb_build_object('success',true,'status','accepted','assignmentId',v_assignment.id);
end;
$function$;

create or replace function public.matmove_fleet_complete_password_setup()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare v_count integer;
begin
  if auth.uid() is null then raise exception 'AUTH: Sign in to MatMove Fleet.'; end if;
  update public.matmove_fleet_memberships
  set requires_password_setup=false,updated_at=clock_timestamp()
  where user_id=auth.uid() and status='active' and requires_password_setup=true;
  get diagnostics v_count=row_count;
  if v_count=0 then return jsonb_build_object('success',true,'changed',false); end if;
  return jsonb_build_object('success',true,'changed',true);
end;
$function$;

-- A driver assigned to a fleet uses the fleet vehicle's category for dispatch.
-- Existing independent Drivers continue using their own registered profile vehicle.
create or replace function public.matmove_set_driver_presence(
  p_action text,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_accuracy_m double precision default null,
  p_observed_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_actor uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_busy boolean;
  v_vehicle_type text;
  v_has_fleet_assignment boolean := false;
begin
  if v_actor is null then raise exception 'AUTH: Sign in to manage driver availability.'; end if;
  if p_action not in ('online','heartbeat','offline') then raise exception 'INVALID: Unknown availability action.'; end if;
  select * into v_profile from public.profiles where id=v_actor for update;
  if not found or v_profile.role is distinct from 'driver' then raise exception 'FORBIDDEN: Driver account required.'; end if;

  if p_action='offline' then
    update public.matmove_driver_presence set is_online=false,last_seen_at=now(),updated_at=now()
      where driver_id=v_actor;
    return jsonb_build_object('online',false,'serverTime',now());
  end if;

  select exists (
    select 1 from public.matmove_fleet_driver_assignments assignment
    where assignment.driver_id=v_actor and assignment.status='active'
  ) into v_has_fleet_assignment;

  if v_has_fleet_assignment then
    select vehicle.vehicle_type into v_vehicle_type
    from public.matmove_fleet_driver_assignments assignment
    join public.matmove_fleet_vehicles vehicle on vehicle.id=assignment.vehicle_id
    join public.matmove_fleets fleet on fleet.id=assignment.fleet_id
    where assignment.driver_id=v_actor and assignment.status='active'
      and vehicle.status='active' and fleet.status='active'
    limit 1;
    if v_vehicle_type is null then
      raise exception 'FORBIDDEN: Your fleet vehicle is not active. Contact your Fleet Manager before going online.';
    end if;
  else
    v_vehicle_type := v_profile.vehicle_type;
  end if;

  if p_action='heartbeat' and not exists (
    select 1 from public.matmove_driver_presence d
    where d.driver_id=v_actor and d.is_online=true and d.last_seen_at>now()-interval '45 seconds'
  ) then
    raise exception 'PRESENCE_EXPIRED: Go online again to restart your driver availability.';
  end if;
  if v_profile.kyc_status::text is distinct from 'approved' or coalesce(v_profile.is_wallet_frozen,false) then
    raise exception 'FORBIDDEN: Approved, unfrozen driver account required.';
  end if;
  if nullif(trim(v_vehicle_type),'') is null then
    raise exception 'FORBIDDEN: Complete your verified vehicle category before going online.';
  end if;
  if p_latitude is null or p_longitude is null or p_accuracy_m is null or p_observed_at is null
     or p_latitude not between -90 and 90 or p_longitude not between -180 and 180
     or p_accuracy_m < 0 or p_accuracy_m > 150
     or p_observed_at < now()-interval '30 seconds' or p_observed_at > now()+interval '10 seconds' then
    raise exception 'INVALID_LOCATION: A fresh GPS fix with accuracy of 150 metres or better is required.';
  end if;
  if not exists(select 1 from public.wallets w where w.user_id=v_actor and w.currency='SLE' and coalesce(w.is_frozen,false)=false) then
    raise exception 'FORBIDDEN: An active, unfrozen driver wallet is required.';
  end if;
  select exists(select 1 from public.bookings b where b.driver_id=v_actor and b.status in ('accepted','in_progress')) into v_busy;
  insert into public.matmove_driver_presence(driver_id,is_online,latitude,longitude,accuracy_m,vehicle_type,last_seen_at,updated_at)
  values(v_actor,not v_busy,p_latitude,p_longitude,p_accuracy_m,v_vehicle_type,now(),now())
  on conflict(driver_id) do update set
    is_online=not v_busy,latitude=excluded.latitude,longitude=excluded.longitude,
    accuracy_m=excluded.accuracy_m,vehicle_type=excluded.vehicle_type,
    last_seen_at=now(),updated_at=now();
  return jsonb_build_object('online',not v_busy,'busy',v_busy,'serverTime',now());
end;
$function$;

-- RLS on bookings is scoped by an immutable fleet assignment snapshot.
drop policy if exists matmove_fleet_manager_booking_read on public.bookings;
create policy matmove_fleet_manager_booking_read on public.bookings
for select to authenticated
using (
  exists (
    select 1
    from public.matmove_fleet_trip_links link
    where link.booking_id=bookings.id
      and public.matmove_fleet_manager_can_access(link.fleet_id)
  )
);

-- Final workflow guards: expire stale invites before a new invite is issued,
-- persist expiry responses, and take Drivers offline when their fleet assignment ends.
create or replace function public.matmove_fleet_invite_driver(
  p_fleet_id uuid,
  p_vehicle_id uuid,
  p_driver_phone text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_digits text := regexp_replace(coalesce(p_driver_phone,''),'[^0-9]','','g');
  v_matches uuid[];
  v_driver_id uuid;
  v_vehicle public.matmove_fleet_vehicles%rowtype;
  v_invite public.matmove_fleet_driver_invites%rowtype;
  v_expired integer;
begin
  if not public.matmove_fleet_manager_can_access(p_fleet_id) then
    raise exception 'FORBIDDEN: You do not manage this fleet.';
  end if;
  if length(v_digits)<8 then raise exception 'INVALID: Enter the Driver’s registered phone number.'; end if;

  select * into v_vehicle
  from public.matmove_fleet_vehicles
  where id=p_vehicle_id and fleet_id=p_fleet_id and status='active'
  for update;
  if not found then raise exception 'NOT_FOUND: Choose an active vehicle belonging to this fleet.'; end if;

  select array_agg(candidate.id) into v_matches
  from (
    select profile.id
    from public.profiles profile
    where (profile.role='driver' or profile.customer_onboarding_role='driver')
      and profile.kyc_status='approved'
      and coalesce(profile.is_wallet_frozen,false)=false
      and (
        regexp_replace(coalesce(profile.phone,''),'[^0-9]','','g')=v_digits
        or regexp_replace(coalesce(profile.phone_number,''),'[^0-9]','','g')=v_digits
      )
    order by profile.created_at desc
    limit 2
  ) candidate;

  if coalesce(cardinality(v_matches),0)=0 then
    raise exception 'NOT_FOUND: No approved MatMove Driver account matched that exact registered phone number.';
  end if;
  if cardinality(v_matches)>1 then
    raise exception 'CONFLICT: More than one Driver account matched that phone number. Contact MatMove Support.';
  end if;
  v_driver_id:=v_matches[1];

  update public.matmove_fleet_driver_invites
  set status='expired',responded_at=coalesce(responded_at,now()),
      response_note='Automatically expired before a new invitation.'
  where driver_id=v_driver_id and status='pending' and created_at<now()-interval '14 days';
  get diagnostics v_expired=row_count;

  if exists(
    select 1 from public.matmove_fleet_driver_assignments assignment
    where assignment.driver_id=v_driver_id and assignment.status='active'
  ) then
    raise exception 'CONFLICT: This Driver is already assigned to an active fleet. The Driver must leave that fleet before accepting another invitation.';
  end if;
  if exists(
    select 1 from public.bookings booking
    where booking.driver_id=v_driver_id and booking.status in ('accepted','in_progress')
  ) then
    raise exception 'CONFLICT: This Driver has an active trip. Invite them again after the trip is complete.';
  end if;
  if exists(
    select 1 from public.matmove_fleet_driver_invites invite
    where invite.driver_id=v_driver_id and invite.status='pending'
  ) then
    raise exception 'CONFLICT: This Driver already has a pending fleet invitation.';
  end if;
  if exists(
    select 1 from public.matmove_fleet_driver_assignments assignment
    where assignment.vehicle_id=p_vehicle_id and assignment.status='active'
  ) then
    raise exception 'CONFLICT: This vehicle already has an active Driver assignment.';
  end if;

  insert into public.matmove_fleet_driver_invites(
    fleet_id,driver_id,vehicle_id,driver_phone_snapshot,invited_by
  )
  values(p_fleet_id,v_driver_id,p_vehicle_id,p_driver_phone,auth.uid())
  returning * into v_invite;

  return jsonb_build_object(
    'success',true,'inviteId',v_invite.id,'status',v_invite.status,
    'expiredPreviousInvites',v_expired,
    'message','Invitation sent. The Driver must accept it in the MatMove Driver app before the vehicle is assigned.'
  );
end;
$function$;

create or replace function public.matmove_fleet_respond_driver_invite(
  p_invite_id uuid,
  p_accept boolean,
  p_response_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_user_id uuid:=auth.uid();
  v_invite public.matmove_fleet_driver_invites%rowtype;
  v_vehicle public.matmove_fleet_vehicles%rowtype;
  v_assignment public.matmove_fleet_driver_assignments%rowtype;
  v_profile public.profiles%rowtype;
begin
  if v_user_id is null then raise exception 'AUTH: Sign in to MatMove Driver.'; end if;

  select * into v_invite
  from public.matmove_fleet_driver_invites
  where id=p_invite_id and driver_id=v_user_id
  for update;
  if not found or v_invite.status<>'pending' then
    raise exception 'NOT_FOUND: This fleet invitation is no longer available.';
  end if;

  if v_invite.created_at<now()-interval '14 days' then
    update public.matmove_fleet_driver_invites
    set status='expired',responded_at=now(),response_note='Expired before Driver response.'
    where id=v_invite.id;
    insert into public.matmove_fleet_audit_events(
      fleet_id,actor_id,action,target_type,target_id,details
    ) values(
      v_invite.fleet_id,v_user_id,'DRIVER_FLEET_INVITE_EXPIRED',
      'fleet_invite',v_invite.id,'{}'::jsonb
    );
    return jsonb_build_object(
      'success',true,'status','expired',
      'message','This fleet invitation has expired. Ask the Fleet Manager to send a new one.'
    );
  end if;

  if not p_accept then
    update public.matmove_fleet_driver_invites
    set status='rejected',responded_at=now(),
        response_note=left(nullif(btrim(p_response_note),''),300)
    where id=v_invite.id;
    insert into public.matmove_fleet_audit_events(
      fleet_id,actor_id,action,target_type,target_id,details
    ) values(
      v_invite.fleet_id,v_user_id,'DRIVER_REJECTED_FLEET_INVITE',
      'fleet_invite',v_invite.id,'{}'::jsonb
    );
    return jsonb_build_object('success',true,'status','rejected');
  end if;

  select * into v_profile from public.profiles where id=v_user_id;
  if not found
     or not (v_profile.role='driver' or v_profile.customer_onboarding_role='driver')
     or v_profile.kyc_status is distinct from 'approved'
     or coalesce(v_profile.is_wallet_frozen,false) then
    raise exception 'FORBIDDEN: Your Driver verification or account status no longer allows fleet assignment.';
  end if;

  if exists(
    select 1 from public.matmove_fleet_driver_assignments assignment
    where assignment.driver_id=v_user_id and assignment.status='active'
  ) then
    raise exception 'CONFLICT: You are already assigned to an active fleet.';
  end if;
  if exists(
    select 1 from public.bookings booking
    where booking.driver_id=v_user_id and booking.status in ('accepted','in_progress')
  ) then
    raise exception 'CONFLICT: Complete your active trip before accepting a fleet assignment.';
  end if;

  select vehicle.* into v_vehicle
  from public.matmove_fleet_vehicles vehicle
  join public.matmove_fleets fleet on fleet.id=vehicle.fleet_id
  where vehicle.id=v_invite.vehicle_id
    and vehicle.fleet_id=v_invite.fleet_id
    and vehicle.status='active'
    and fleet.status='active'
  for update of vehicle;
  if not found then raise exception 'NOT_FOUND: The fleet or vehicle is no longer active.'; end if;

  if exists(
    select 1 from public.matmove_fleet_driver_assignments assignment
    where assignment.vehicle_id=v_vehicle.id and assignment.status='active'
  ) then
    raise exception 'CONFLICT: This fleet vehicle has already been assigned to another Driver.';
  end if;

  insert into public.matmove_fleet_driver_assignments(
    fleet_id,driver_id,vehicle_id,invite_id,status,invited_by,accepted_at,starts_at
  )
  values(
    v_invite.fleet_id,v_user_id,v_vehicle.id,v_invite.id,'active',
    v_invite.invited_by,now(),now()
  )
  returning * into v_assignment;

  update public.matmove_fleet_driver_invites
  set status='accepted',responded_at=now(),
      response_note=left(nullif(btrim(p_response_note),''),300)
  where id=v_invite.id;

  insert into public.matmove_fleet_audit_events(
    fleet_id,actor_id,action,target_type,target_id,details
  ) values(
    v_invite.fleet_id,v_user_id,'DRIVER_ACCEPTED_FLEET_INVITE',
    'fleet_driver_assignment',v_assignment.id,
    jsonb_build_object('vehicleId',v_vehicle.id)
  );

  return jsonb_build_object(
    'success',true,'status','accepted','assignmentId',v_assignment.id
  );
end;
$function$;

create or replace function public.matmove_fleet_end_driver_assignment(
  p_assignment_id uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_assignment public.matmove_fleet_driver_assignments%rowtype;
begin
  select * into v_assignment
  from public.matmove_fleet_driver_assignments
  where id=p_assignment_id and status='active'
  for update;
  if not found then raise exception 'NOT_FOUND: Active fleet assignment not found.'; end if;
  if not public.matmove_fleet_manager_can_access(v_assignment.fleet_id) then
    raise exception 'FORBIDDEN: You do not manage this fleet.';
  end if;
  if exists(
    select 1 from public.bookings booking
    where booking.driver_id=v_assignment.driver_id
      and booking.status in ('accepted','in_progress')
  ) then
    raise exception 'CONFLICT: This Driver has an active trip. End the fleet assignment after the trip is complete.';
  end if;

  update public.matmove_fleet_driver_assignments
  set status='ended',ends_at=now(),ended_by=auth.uid(),
      end_reason=left(nullif(btrim(p_reason),''),300)
  where id=v_assignment.id;

  update public.matmove_driver_presence
  set is_online=false,last_seen_at=now(),updated_at=now()
  where driver_id=v_assignment.driver_id;

  insert into public.matmove_fleet_audit_events(
    fleet_id,actor_id,action,target_type,target_id,details
  ) values(
    v_assignment.fleet_id,auth.uid(),'DRIVER_UNASSIGNED',
    'fleet_driver_assignment',v_assignment.id,
    jsonb_build_object(
      'driverId',v_assignment.driver_id,
      'vehicleId',v_assignment.vehicle_id,
      'reason',left(nullif(btrim(p_reason),''),300)
    )
  );

  return jsonb_build_object('success',true,'assignmentId',v_assignment.id,'status','ended');
end;
$function$;

revoke all on function private.matmove_fleet_capture_booking_assignment() from public,anon,authenticated;
revoke all on function private.matmove_fleet_membership_session_revocation() from public,anon,authenticated;
revoke all on function private.matmove_fleet_audit_capture() from public,anon,authenticated;

-- Explicit Data API grants: new public tables are not automatically exposed by
-- default on Supabase projects after the October 2026 Data API change.
grant select,insert,update on public.matmove_fleets to authenticated;
grant select,insert,update,delete on public.matmove_fleet_memberships to authenticated;
grant select,insert,update,delete on public.matmove_fleet_vehicles to authenticated;
grant select,insert,update,delete on public.matmove_fleet_driver_invites to authenticated;
grant select,insert,update,delete on public.matmove_fleet_driver_assignments to authenticated;
grant select,insert,update,delete on public.matmove_fleet_trip_links to authenticated;
grant select,insert,update,delete on public.matmove_fleet_manager_sessions to authenticated;
grant select,insert,update,delete on public.matmove_fleet_audit_events to authenticated;
revoke all on public.matmove_fleets,public.matmove_fleet_memberships,public.matmove_fleet_vehicles,
  public.matmove_fleet_driver_invites,public.matmove_fleet_driver_assignments,
  public.matmove_fleet_trip_links,public.matmove_fleet_manager_sessions,public.matmove_fleet_audit_events
from anon;

revoke all on function public.matmove_fleet_owner() from public,anon;
revoke all on function public.matmove_fleet_session_valid() from public,anon;
revoke all on function public.matmove_fleet_manager_can_access(uuid) from public,anon;
revoke all on function public.matmove_fleet_manager_me() from public,anon;
revoke all on function public.matmove_fleet_session_touch(text,text) from public,anon;
revoke all on function public.matmove_fleet_revoke_sessions(uuid) from public,anon;
revoke all on function public.matmove_fleet_complete_password_setup() from public,anon;
revoke all on function public.matmove_fleet_create(text,text,text,text,text,text,text) from public,anon;
revoke all on function public.matmove_fleet_invite_driver(uuid,uuid,text) from public,anon;
revoke all on function public.matmove_fleet_end_driver_assignment(uuid,text) from public,anon;
revoke all on function public.matmove_fleet_driver_workspace() from public,anon;
revoke all on function public.matmove_fleet_dashboard(uuid) from public,anon;
revoke all on function public.matmove_fleet_driver_status(uuid) from public,anon;
revoke all on function public.matmove_fleet_trips(uuid,integer) from public,anon;
revoke all on function public.matmove_fleet_respond_driver_invite(uuid,boolean,text) from public,anon;

grant execute on function public.matmove_fleet_owner() to authenticated;
grant execute on function public.matmove_fleet_session_valid() to authenticated;
grant execute on function public.matmove_fleet_manager_can_access(uuid) to authenticated;
grant execute on function public.matmove_fleet_manager_me() to authenticated;
grant execute on function public.matmove_fleet_session_touch(text,text) to authenticated;
grant execute on function public.matmove_fleet_revoke_sessions(uuid) to authenticated;
grant execute on function public.matmove_fleet_complete_password_setup() to authenticated;
grant execute on function public.matmove_fleet_create(text,text,text,text,text,text,text) to authenticated;
grant execute on function public.matmove_fleet_invite_driver(uuid,uuid,text) to authenticated;
grant execute on function public.matmove_fleet_end_driver_assignment(uuid,text) to authenticated;
grant execute on function public.matmove_fleet_driver_workspace() to authenticated;
grant execute on function public.matmove_fleet_dashboard(uuid) to authenticated;
grant execute on function public.matmove_fleet_driver_status(uuid) to authenticated;
grant execute on function public.matmove_fleet_trips(uuid,integer) to authenticated;
grant execute on function public.matmove_fleet_respond_driver_invite(uuid,boolean,text) to authenticated;

revoke all on function public.matmove_fleet_set_updated_at() from public,anon;
notify pgrst, 'reload schema';
commit;
