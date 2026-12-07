-- Several legacy owner-only Admin RPCs checked staff ownership but did not
-- enforce the registered 24-hour / 15-minute Admin session. Move their original
-- implementations behind non-client-callable base names and expose guarded wrappers.

alter function public.matmove_admin_audit_feed(integer)
  rename to matmove_admin_audit_feed_staff_base;
alter function public.matmove_admin_bulk_update_role(uuid[], text)
  rename to matmove_admin_bulk_update_role_staff_base;
alter function public.matmove_admin_restore_customer_role(uuid)
  rename to matmove_admin_restore_customer_role_staff_base;
alter function public.matmove_admin_set_staff_role(uuid)
  rename to matmove_admin_set_staff_role_staff_base;

revoke all on function public.matmove_admin_audit_feed_staff_base(integer)
  from public, anon, authenticated;
revoke all on function public.matmove_admin_bulk_update_role_staff_base(uuid[], text)
  from public, anon, authenticated;
revoke all on function public.matmove_admin_restore_customer_role_staff_base(uuid)
  from public, anon, authenticated;
revoke all on function public.matmove_admin_set_staff_role_staff_base(uuid)
  from public, anon, authenticated;

create function public.matmove_admin_audit_feed(p_limit integer default 250)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() is null or not public.matmove_admin_session_valid() then
    raise exception 'SESSION_INVALID: A current Admin session is required.';
  end if;
  if not public.matmove_admin_can('logs') then
    raise exception 'FORBIDDEN: Audit access has not been assigned.';
  end if;
  return public.matmove_admin_audit_feed_staff_base(p_limit);
end;
$function$;

create function public.matmove_admin_bulk_update_role(p_user_ids uuid[], p_new_role text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() is null or not public.matmove_admin_session_valid() then
    raise exception 'SESSION_INVALID: A current Admin session is required.';
  end if;
  return public.matmove_admin_bulk_update_role_staff_base(p_user_ids, p_new_role);
end;
$function$;

create function public.matmove_admin_restore_customer_role(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() is null or not public.matmove_admin_session_valid() then
    raise exception 'SESSION_INVALID: A current Admin session is required.';
  end if;
  return public.matmove_admin_restore_customer_role_staff_base(p_user_id);
end;
$function$;

create function public.matmove_admin_set_staff_role(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() is null or not public.matmove_admin_session_valid() then
    raise exception 'SESSION_INVALID: A current Admin session is required.';
  end if;
  return public.matmove_admin_set_staff_role_staff_base(p_user_id);
end;
$function$;

revoke all on function public.matmove_admin_audit_feed(integer) from public, anon;
revoke all on function public.matmove_admin_bulk_update_role(uuid[], text) from public, anon;
revoke all on function public.matmove_admin_restore_customer_role(uuid) from public, anon;
revoke all on function public.matmove_admin_set_staff_role(uuid) from public, anon;

grant execute on function public.matmove_admin_audit_feed(integer) to authenticated;
grant execute on function public.matmove_admin_bulk_update_role(uuid[], text) to authenticated;
grant execute on function public.matmove_admin_restore_customer_role(uuid) to authenticated;
grant execute on function public.matmove_admin_set_staff_role(uuid) to authenticated;
