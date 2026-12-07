begin;

-- Optional promotional notifications are opt-in. Transactional and safety
-- notifications remain available to every eligible customer.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

create table if not exists private.matmove_notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  promotional_updates boolean not null default true,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

alter table private.matmove_notification_preferences enable row level security;
revoke all on table private.matmove_notification_preferences
  from public, anon, authenticated, service_role;

create or replace function public.matmove_notification_preferences()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  actor uuid := auth.uid();
  opted_in boolean;
begin
  if actor is null then
    raise exception 'AUTH: Sign in to manage notification preferences.';
  end if;
  if not public.matmove_notification_customer(actor) then
    raise exception 'ACCESS: A MatMove customer account is required.';
  end if;

  select p.promotional_updates into opted_in
  from private.matmove_notification_preferences p
  where p.user_id = actor;

  return jsonb_build_object(
    'user_id', actor,
    'promotional_updates', coalesce(opted_in, true)
  );
end;
$function$;

create or replace function public.matmove_notification_preferences_update(
  p_promotional_updates boolean
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  actor uuid := auth.uid();
  opted_in boolean;
begin
  if actor is null then
    raise exception 'AUTH: Sign in to manage notification preferences.';
  end if;
  if not public.matmove_notification_customer(actor) then
    raise exception 'ACCESS: A MatMove customer account is required.';
  end if;
  if p_promotional_updates is null then
    raise exception 'INVALID: Choose whether to receive promotional updates.';
  end if;

  insert into private.matmove_notification_preferences(user_id, promotional_updates)
  values (actor, p_promotional_updates)
  on conflict (user_id) do update
    set promotional_updates = excluded.promotional_updates,
        updated_at = clock_timestamp()
  returning promotional_updates into opted_in;

  return jsonb_build_object(
    'user_id', actor,
    'promotional_updates', opted_in,
    'updated', true
  );
end;
$function$;

-- Replace the send RPC so optional home/games announcements are delivered
-- only to customers who explicitly opted in. Other destinations are unchanged.
create or replace function public.matmove_admin_send_notification(
  p_request_key uuid,
  p_audience text,
  p_target_id uuid,
  p_title text,
  p_body text,
  p_destination text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  actor uuid;
  v public.matmove_notification_messages%rowtype;
  n integer;
  clean_title text := btrim(p_title);
  clean_body text := btrim(p_body);
begin
  actor := public.matmove_notification_sender();
  if p_request_key is null
    or p_audience is null
    or p_audience not in ('all','rider','driver','merchant','user')
    or clean_title is null or length(clean_title) not between 1 and 100
    or clean_body is null or length(clean_body) not between 1 and 2000
    or ((p_audience='user') is distinct from (p_target_id is not null))
    or (p_destination is not null and p_destination not in ('home','wallet','trips','games','account','kyc')) then
    raise exception 'INVALID: Review the audience, title, message and destination.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request_key::text,0));
  select * into v from public.matmove_notification_messages
  where sender_id=actor and request_key=p_request_key;

  if found then
    if v.audience is distinct from p_audience
      or v.target_id is distinct from p_target_id
      or v.title is distinct from clean_title
      or v.body is distinct from clean_body
      or v.destination is distinct from p_destination then
      raise exception 'CONFLICT: This request key belongs to a different message.';
    end if;
    return jsonb_build_object(
      'id',v.id,'sender_id',v.sender_id,'request_key',v.request_key,
      'recipient_count',v.recipient_count,'created_at',v.created_at
    );
  end if;

  if p_audience='user' and not public.matmove_notification_customer(p_target_id) then
    raise exception 'INVALID: Select an existing customer account.';
  end if;

  insert into public.matmove_notification_messages(
    sender_id,request_key,audience,target_id,title,body,destination
  ) values (
    actor,p_request_key,p_audience,p_target_id,clean_title,clean_body,p_destination
  ) returning * into v;

  insert into public.matmove_notification_inbox(message_id,user_id)
  select v.id,p.id
  from public.profiles p
  where public.matmove_notification_customer(p.id)
    and (p_audience='all'
      or (p_audience='user' and p.id=p_target_id)
      or p.role::text=p_audience)
    and (
      p_destination is null
      or p_destination not in ('home','games')
      or not exists (
        select 1
        from private.matmove_notification_preferences np
        where np.user_id=p.id
          and np.promotional_updates is false
      )
    );

  get diagnostics n=row_count;
  if n=0 then
    raise exception 'EMPTY: No eligible customers match this audience and notification preference. Nothing sent.';
  end if;

  update public.matmove_notification_messages
  set recipient_count=n where id=v.id;

  return jsonb_build_object(
    'id',v.id,'sender_id',actor,'request_key',v.request_key,
    'recipient_count',n,'created_at',v.created_at
  );
end;
$function$;

revoke all on function public.matmove_notification_preferences() from public, anon;
revoke all on function public.matmove_notification_preferences_update(boolean) from public, anon;
revoke all on function public.matmove_admin_send_notification(uuid,text,uuid,text,text,text)
  from public, anon;
grant execute on function public.matmove_notification_preferences() to authenticated;
grant execute on function public.matmove_notification_preferences_update(boolean) to authenticated;
grant execute on function public.matmove_admin_send_notification(uuid,text,uuid,text,text,text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
