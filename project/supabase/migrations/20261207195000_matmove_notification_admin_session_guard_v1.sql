-- Keep notification administration behind the same registered, time-bounded
-- Admin session gate as the rest of the permission-protected Admin RPC surface.
create or replace function public.matmove_notification_sender()
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'AUTH: Sign in to Admin.';
  end if;

  if not public.matmove_admin_session_valid() then
    raise exception 'SESSION_INVALID: Your Admin session has expired. Sign in again.';
  end if;

  perform 1
  from public.matmove_staff_access a
  where a.id = actor
    and a.is_active = true
    and coalesce(to_jsonb(a)->>'removed_at', '') = ''
    and (a.is_owner or a.permissions ? 'notifications')
  for share;

  if not found then
    raise exception 'ACCESS: Notifications assignment required.';
  end if;

  return actor;
end;
$function$;

revoke all on function public.matmove_notification_sender() from public, anon;
grant execute on function public.matmove_notification_sender() to authenticated;
