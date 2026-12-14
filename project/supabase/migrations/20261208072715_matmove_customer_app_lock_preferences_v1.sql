-- MatMove customer-controlled app passcode lock.
-- Existing configured passcodes remain enabled to preserve current protection.
-- New customer accounts may use the app without configuring an app lock.

begin;

alter table public.matmove_customer_passcodes
  add column if not exists app_lock_enabled boolean;

update public.matmove_customer_passcodes
   set app_lock_enabled = (pin_hash is not null)
 where app_lock_enabled is null;

alter table public.matmove_customer_passcodes
  alter column app_lock_enabled set default false,
  alter column app_lock_enabled set not null;

do $constraint$
begin
  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'public.matmove_customer_passcodes'::regclass
       and conname = 'matmove_customer_passcodes_app_lock_requires_pin'
  ) then
    alter table public.matmove_customer_passcodes
      add constraint matmove_customer_passcodes_app_lock_requires_pin
      check (app_lock_enabled = false or pin_hash is not null);
  end if;
end;
$constraint$;

create or replace function public.matmove_customer_passcode_lock_lifecycle()
returns trigger
language plpgsql
security invoker
set search_path = pg_catalog
as $function$
begin
  if tg_op = 'INSERT' then
    new.app_lock_enabled := (new.pin_hash is not null);
  elsif new.pin_hash is null then
    new.app_lock_enabled := false;
  elsif old.pin_hash is null and new.pin_hash is not null then
    -- Creating a passcode from the Security screen is an explicit opt-in.
    new.app_lock_enabled := true;
  end if;
  return new;
end;
$function$;

drop trigger if exists matmove_customer_passcode_lock_lifecycle
  on public.matmove_customer_passcodes;
create trigger matmove_customer_passcode_lock_lifecycle
before insert or update of pin_hash on public.matmove_customer_passcodes
for each row execute function public.matmove_customer_passcode_lock_lifecycle();

revoke all on function public.matmove_customer_passcode_lock_lifecycle()
  from public, anon, authenticated, service_role;

create or replace function public.matmove_customer_passcode_app_lock_status()
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $function$
declare
  uid uuid := auth.uid();
  r public.matmove_customer_passcodes%rowtype;
begin
  if uid is null then
    raise exception 'AUTH: Sign in to continue.';
  end if;

  perform public.matmove_preferences_role(uid);

  if exists (
    select 1 from public.matmove_staff_access
     where id = uid and is_active = true and removed_at is null
  ) then
    raise exception 'ACCESS: Customer account required.';
  end if;

  insert into public.matmove_customer_passcodes(user_id)
  values (uid)
  on conflict (user_id) do nothing;

  select * into r
    from public.matmove_customer_passcodes
   where user_id = uid;

  return jsonb_build_object(
    'userId', uid,
    'configured', r.pin_hash is not null,
    'digits', r.digits,
    'enabled', r.app_lock_enabled
  );
end;
$function$;

revoke all on function public.matmove_customer_passcode_app_lock_status()
  from public, anon, service_role;
grant execute on function public.matmove_customer_passcode_app_lock_status()
  to authenticated;

create or replace function public.matmove_customer_passcode_app_lock_set(
  p_enabled boolean,
  p_pin text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  uid uuid := auth.uid();
  r public.matmove_customer_passcodes%rowtype;
  v_wait integer := 0;
  v_code text := 'incorrect';
begin
  if uid is null then
    raise exception 'AUTH: Sign in to continue.';
  end if;

  if p_enabled is null then
    raise exception 'INVALID: Choose whether the app passcode should be enabled.';
  end if;

  perform public.matmove_preferences_role(uid);

  if exists (
    select 1 from public.matmove_staff_access
     where id = uid and is_active = true and removed_at is null
  ) then
    raise exception 'ACCESS: Customer account required.';
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('matmove-passcode:' || uid::text, 0)
  );

  insert into public.matmove_customer_passcodes(user_id)
  values (uid)
  on conflict (user_id) do nothing;

  select * into r
    from public.matmove_customer_passcodes
   where user_id = uid
   for update;

  if p_enabled = r.app_lock_enabled then
    return jsonb_build_object(
      'userId', uid, 'configured', r.pin_hash is not null,
      'digits', r.digits, 'enabled', r.app_lock_enabled,
      'ok', true, 'code', 'unchanged',
      'attemptsRemaining', 5 - r.failures, 'retryAfterSeconds', 0
    );
  end if;

  if r.blocked_until > clock_timestamp() then
    v_code := 'cooldown';
    v_wait := greatest(
      1,
      ceil(extract(epoch from (r.blocked_until - clock_timestamp())))::integer
    );
  elsif r.pin_hash is null then
    if p_enabled then
      raise exception 'SETUP_REQUIRED: Create a passcode before enabling the app lock.';
    end if;

    update public.matmove_customer_passcodes
       set app_lock_enabled = false,
           failures = 0,
           blocked_until = null,
           updated_at = clock_timestamp()
     where user_id = uid
     returning * into r;

    return jsonb_build_object(
      'userId', uid, 'configured', false, 'digits', r.digits,
      'enabled', false, 'ok', true, 'code', 'disabled',
      'attemptsRemaining', 5, 'retryAfterSeconds', 0
    );
  elsif p_pin is not null
    and p_pin ~ '^[0-9]{4,10}$'
    and length(p_pin) = r.digits
    and public.matmove_pin_crypt(p_pin, r.pin_hash) = r.pin_hash then

    update public.matmove_customer_passcodes
       set app_lock_enabled = p_enabled,
           failures = 0,
           blocked_until = null,
           updated_at = clock_timestamp()
     where user_id = uid
     returning * into r;

    return jsonb_build_object(
      'userId', uid, 'configured', true, 'digits', r.digits,
      'enabled', r.app_lock_enabled, 'ok', true,
      'code', case when p_enabled then 'enabled' else 'disabled' end,
      'attemptsRemaining', 5, 'retryAfterSeconds', 0
    );
  else
    update public.matmove_customer_passcodes
       set failures = case
         when blocked_until is not null then 1
         else least(failures + 1, 5)
       end,
       blocked_until = case
         when blocked_until is null and failures >= 4
           then clock_timestamp() + interval '5 minutes'
         else null
       end
     where user_id = uid
     returning * into r;

    v_code := case when r.blocked_until is not null then 'cooldown' else 'incorrect' end;
    if r.blocked_until is not null then v_wait := 300; end if;
  end if;

  return jsonb_build_object(
    'userId', uid,
    'configured', r.pin_hash is not null,
    'digits', r.digits,
    'enabled', r.app_lock_enabled,
    'ok', false,
    'code', v_code,
    'attemptsRemaining', 5 - r.failures,
    'retryAfterSeconds', v_wait
  );
end;
$function$;

revoke all on function public.matmove_customer_passcode_app_lock_set(boolean, text)
  from public, anon, service_role;
grant execute on function public.matmove_customer_passcode_app_lock_set(boolean, text)
  to authenticated;

notify pgrst, 'reload schema';

commit;
