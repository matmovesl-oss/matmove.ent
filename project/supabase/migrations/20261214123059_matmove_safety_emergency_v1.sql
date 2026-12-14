begin;

create table if not exists public.matmove_emergency_incidents (
  id uuid primary key default gen_random_uuid(),
  incident_number bigint generated always as identity unique,
  customer_id uuid not null references auth.users(id) on delete restrict,
  customer_role text not null check (customer_role in ('rider','driver','merchant')),
  booking_id uuid references public.bookings(id) on delete set null,
  request_key uuid not null,
  category text not null check (category in ('personal_safety','medical','accident','harassment','other')),
  description text not null check (length(btrim(description)) between 1 and 2000),
  latitude double precision,
  longitude double precision,
  priority text not null default 'high' check (priority in ('high','critical')),
  status text not null default 'new' check (status in ('new','acknowledged','in_progress','resolved')),
  assigned_to uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  resolved_at timestamptz,
  unique(customer_id, request_key),
  check ((latitude is null) = (longitude is null)),
  check (latitude is null or latitude between -90 and 90),
  check (longitude is null or longitude between -180 and 180)
);

create table if not exists public.matmove_emergency_messages (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.matmove_emergency_incidents(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete restrict,
  sender_type text not null check (sender_type in ('customer','admin')),
  request_key uuid not null,
  body text not null check (length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default clock_timestamp(),
  read_at timestamptz,
  unique(incident_id,sender_id,request_key)
);

create table if not exists public.matmove_emergency_events (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.matmove_emergency_incidents(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  actor_type text not null check (actor_type in ('customer','admin','system')),
  event_type text not null check (event_type in ('incident_reported','status_changed','assignment_changed','admin_reply','customer_reply')),
  old_status text,
  new_status text,
  old_assigned_to uuid,
  new_assigned_to uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists matmove_emergency_incidents_status_created_idx
  on public.matmove_emergency_incidents(status,priority,created_at desc);
create index if not exists matmove_emergency_incidents_customer_created_idx
  on public.matmove_emergency_incidents(customer_id,created_at desc);
create index if not exists matmove_emergency_messages_incident_created_idx
  on public.matmove_emergency_messages(incident_id,created_at,id);
create index if not exists matmove_emergency_messages_unread_idx
  on public.matmove_emergency_messages(incident_id,sender_type,read_at)
  where read_at is null;
create index if not exists matmove_emergency_events_incident_created_idx
  on public.matmove_emergency_events(incident_id,created_at desc);

alter table public.matmove_emergency_incidents enable row level security;
alter table public.matmove_emergency_messages enable row level security;
alter table public.matmove_emergency_events enable row level security;
revoke all on public.matmove_emergency_incidents,public.matmove_emergency_messages,public.matmove_emergency_events from public,anon,authenticated;
grant select on public.matmove_emergency_incidents,public.matmove_emergency_messages to authenticated;

drop policy if exists matmove_emergency_incidents_read_own_or_support on public.matmove_emergency_incidents;
create policy matmove_emergency_incidents_read_own_or_support
  on public.matmove_emergency_incidents for select to authenticated
  using (customer_id=(select auth.uid()) or public.matmove_admin_can('support'));

drop policy if exists matmove_emergency_messages_read_own_or_support on public.matmove_emergency_messages;
create policy matmove_emergency_messages_read_own_or_support
  on public.matmove_emergency_messages for select to authenticated
  using (
    exists(select 1 from public.matmove_emergency_incidents i
      where i.id=incident_id and (i.customer_id=(select auth.uid()) or public.matmove_admin_can('support')))
  );

create or replace function public.matmove_emergency_customer_actor()
returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare actor uuid:=auth.uid();
begin
  if actor is null or not exists(
    select 1 from public.profiles p
    join auth.users u on u.id=p.id
    where p.id=actor
      and (p.role::text in ('rider','driver','merchant')
        or exists(select 1 from public.user_roles r where r.profile_id=actor and r.role::text in ('rider','driver','merchant')))
      and not exists(select 1 from public.matmove_staff_access a where a.id=actor and a.is_active and a.removed_at is null)
  ) then
    raise exception 'ACCESS: A valid MatMove customer account is required.';
  end if;
  return actor;
end;
$function$;

create or replace function public.matmove_emergency_admin_actor()
returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare actor uuid:=auth.uid();
begin
  if actor is null or not public.matmove_admin_can('support') then
    raise exception 'ACCESS: Safety & Emergency Support assignment required.';
  end if;
  return actor;
end;
$function$;

create or replace function public.matmove_emergency_public_support_contact()
returns jsonb
language sql
stable
security definer
set search_path=''
as $function$
  select jsonb_build_object(
    'whatsapp_phone', regexp_replace(c.whatsapp_phone, '[^0-9]', '', 'g')
  )
  from public.matmove_public_contacts c
  where c.kind='whatsapp'
    and c.is_active is true
    and nullif(regexp_replace(coalesce(c.whatsapp_phone,''), '[^0-9]', '', 'g'),'') is not null
  order by c.display_order asc, c.id asc
  limit 1;
$function$;

create or replace function public.matmove_emergency_log_incident_update()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
declare actor uuid:=auth.uid();
begin
  if old.status is distinct from new.status or old.assigned_to is distinct from new.assigned_to then
    insert into public.matmove_emergency_events(
      incident_id,actor_id,actor_type,event_type,old_status,new_status,old_assigned_to,new_assigned_to,details
    ) values (
      new.id,actor,
      case when actor is not null and public.matmove_admin_can('support') then 'admin' else 'system' end,
      case when old.status is distinct from new.status and old.assigned_to is distinct from new.assigned_to then 'status_changed'
        when old.assigned_to is distinct from new.assigned_to then 'assignment_changed' else 'status_changed' end,
      old.status,new.status,old.assigned_to,new.assigned_to,'{}'::jsonb
    );
  end if;
  return new;
end;
$function$;

drop trigger if exists matmove_emergency_log_update on public.matmove_emergency_incidents;
create trigger matmove_emergency_log_update
after update of status,assigned_to on public.matmove_emergency_incidents
for each row execute function public.matmove_emergency_log_incident_update();

create or replace function public.matmove_emergency_customer_open(
  p_request_key uuid,
  p_customer_role text,
  p_category text,
  p_description text,
  p_booking_id uuid default null,
  p_latitude double precision default null,
  p_longitude double precision default null
)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  actor uuid:=public.matmove_emergency_customer_actor();
  v_role text;
  clean_description text:=btrim(p_description);
  incident public.matmove_emergency_incidents%rowtype;
  message public.matmove_emergency_messages%rowtype;
begin
  if p_request_key is null or coalesce(p_customer_role,'') not in ('rider','driver','merchant') or coalesce(p_category,'') not in ('personal_safety','medical','accident','harassment','other')
    or clean_description is null or length(clean_description) not between 1 and 2000
    or ((p_latitude is null) <> (p_longitude is null))
    or (p_latitude is not null and (p_latitude not between -90 and 90 or p_longitude not between -180 and 180)) then
    raise exception 'INVALID: Review the incident type, description and location.';
  end if;

  select p.role::text into v_role from public.profiles p where p.id=actor;
  if coalesce(v_role,'') not in ('rider','driver','merchant') or not (
    v_role=p_customer_role or exists(select 1 from public.user_roles r where r.profile_id=actor and r.role::text=p_customer_role)
  ) then
    raise exception 'ACCESS: This customer role is not linked to the account.';
  end if;

  if p_booking_id is not null and not exists(
    select 1 from public.bookings b where b.id=p_booking_id and (b.rider_id=actor or b.driver_id=actor)
  ) then
    raise exception 'ACCESS: The selected ride is not linked to this account.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(actor::text||':'||p_request_key::text,0));
  select * into incident from public.matmove_emergency_incidents
    where customer_id=actor and request_key=p_request_key;
  if found then
    if incident.customer_role is distinct from p_customer_role or incident.category is distinct from p_category or incident.description is distinct from clean_description
      or incident.booking_id is distinct from p_booking_id or incident.latitude is distinct from p_latitude
      or incident.longitude is distinct from p_longitude then
      raise exception 'CONFLICT: This incident request key belongs to different information.';
    end if;
    select * into message from public.matmove_emergency_messages
      where incident_id=incident.id and sender_id=actor and request_key=p_request_key;
    return jsonb_build_object('user_id',actor,'incident',jsonb_build_object(
      'id',incident.id,'incident_number',incident.incident_number::text,'category',incident.category,
      'priority',incident.priority,'status',incident.status,'created_at',incident.created_at
    ),'message_id',message.id);
  end if;

  insert into public.matmove_emergency_incidents(
    customer_id,customer_role,booking_id,request_key,category,description,latitude,longitude,priority
  ) values(
    actor,p_customer_role,p_booking_id,p_request_key,p_category,clean_description,p_latitude,p_longitude,
    case when p_category in ('medical','accident','personal_safety','harassment') then 'critical' else 'high' end
  ) returning * into incident;

  insert into public.matmove_emergency_messages(incident_id,sender_id,sender_type,request_key,body)
  values(incident.id,actor,'customer',p_request_key,clean_description) returning * into message;
  insert into public.matmove_emergency_events(incident_id,actor_id,actor_type,event_type,details)
  values(incident.id,actor,'customer','incident_reported',jsonb_build_object('category',p_category,'priority',incident.priority));

  return jsonb_build_object('user_id',actor,'incident',jsonb_build_object(
    'id',incident.id,'incident_number',incident.incident_number::text,'category',incident.category,
    'priority',incident.priority,'status',incident.status,'created_at',incident.created_at
  ),'message_id',message.id);
end;
$function$;

create or replace function public.matmove_emergency_customer_list()
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare actor uuid:=public.matmove_emergency_customer_actor(); items jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',i.id,'incident_number',i.incident_number::text,'category',i.category,'description',i.description,
    'booking_id',i.booking_id,'priority',i.priority,'status',i.status,'created_at',i.created_at,
    'updated_at',i.updated_at,'resolved_at',i.resolved_at,
    'last_message',coalesce((select m.body from public.matmove_emergency_messages m where m.incident_id=i.id order by m.created_at desc,m.id desc limit 1),''),
    'unread_count',(select count(*) from public.matmove_emergency_messages m where m.incident_id=i.id and m.sender_type='admin' and m.read_at is null)
  ) order by i.created_at desc),'[]'::jsonb)
  into items from public.matmove_emergency_incidents i where i.customer_id=actor;
  return jsonb_build_object('user_id',actor,'items',items);
end;
$function$;

create or replace function public.matmove_emergency_customer_messages(p_incident_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare actor uuid:=public.matmove_emergency_customer_actor(); incident public.matmove_emergency_incidents%rowtype; items jsonb;
begin
  select * into incident from public.matmove_emergency_incidents where id=p_incident_id and customer_id=actor;
  if not found then raise exception 'NOT_FOUND: This incident is unavailable.'; end if;
  update public.matmove_emergency_messages set read_at=clock_timestamp()
    where incident_id=incident.id and sender_type='admin' and read_at is null;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',m.id,'sender_type',m.sender_type,'body',m.body,'created_at',m.created_at,'read_at',m.read_at
  ) order by m.created_at,m.id),'[]'::jsonb) into items
  from public.matmove_emergency_messages m where m.incident_id=incident.id;
  return jsonb_build_object('user_id',actor,'incident',jsonb_build_object(
    'id',incident.id,'incident_number',incident.incident_number::text,'category',incident.category,
    'priority',incident.priority,'status',incident.status,'created_at',incident.created_at
  ),'messages',items);
end;
$function$;

create or replace function public.matmove_emergency_customer_message(
  p_incident_id uuid,p_request_key uuid,p_body text
)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare actor uuid:=public.matmove_emergency_customer_actor(); clean_body text:=btrim(p_body);
  incident public.matmove_emergency_incidents%rowtype; message public.matmove_emergency_messages%rowtype;
begin
  if p_incident_id is null or p_request_key is null or clean_body is null or length(clean_body) not between 1 and 2000 then
    raise exception 'INVALID: Enter a message of up to 2,000 characters.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_incident_id::text||':'||p_request_key::text,0));
  select * into incident from public.matmove_emergency_incidents
    where id=p_incident_id and customer_id=actor for update;
  if not found then raise exception 'NOT_FOUND: This incident is unavailable.'; end if;
  select * into message from public.matmove_emergency_messages
    where incident_id=incident.id and sender_id=actor and request_key=p_request_key;
  if found then
    if message.body is distinct from clean_body then raise exception 'CONFLICT: This message key belongs to different content.'; end if;
    return jsonb_build_object('id',message.id,'incident_id',incident.id,'created_at',message.created_at);
  end if;
  insert into public.matmove_emergency_messages(incident_id,sender_id,sender_type,request_key,body)
    values(incident.id,actor,'customer',p_request_key,clean_body) returning * into message;
  insert into public.matmove_emergency_events(incident_id,actor_id,actor_type,event_type,details)
    values(incident.id,actor,'customer','customer_reply','{}'::jsonb);
  update public.matmove_emergency_incidents set status=case when status='resolved' then 'new' else status end,
    resolved_at=null,updated_at=clock_timestamp() where id=incident.id;
  return jsonb_build_object('id',message.id,'incident_id',incident.id,'created_at',message.created_at);
end;
$function$;

create or replace function public.matmove_emergency_admin_list(p_status text default 'all')
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare actor uuid:=public.matmove_emergency_admin_actor(); items jsonb;
begin
  if coalesce(p_status,'') not in ('all','new','acknowledged','in_progress','resolved') then
    raise exception 'INVALID: Choose a valid incident status.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',i.id,'incident_number',i.incident_number::text,'customer_id',i.customer_id,
    'customer_name',coalesce(nullif(to_jsonb(p)->>'full_name',''),nullif(trim(concat_ws(' ',to_jsonb(p)->>'first_name',to_jsonb(p)->>'last_name')),''),u.email,'MatMove customer'),
    'customer_email',u.email,'customer_phone',coalesce(to_jsonb(p)->>'phone',to_jsonb(p)->>'phone_number',to_jsonb(u)->>'phone'),
    'customer_role',i.customer_role,'booking_id',i.booking_id,'category',i.category,'description',i.description,
    'latitude',i.latitude,'longitude',i.longitude,'priority',i.priority,'status',i.status,
    'assigned_to',i.assigned_to,'created_at',i.created_at,'updated_at',i.updated_at,'resolved_at',i.resolved_at,
    'pickup_location',b.pickup_location,'destination_location',b.destination_location,'ride_status',b.status,
    'last_message',coalesce((select m.body from public.matmove_emergency_messages m where m.incident_id=i.id order by m.created_at desc,m.id desc limit 1),''),
    'unread_count',(select count(*) from public.matmove_emergency_messages m where m.incident_id=i.id and m.sender_type='customer' and m.read_at is null)
  ) order by case i.priority when 'critical' then 0 else 1 end,i.created_at desc),'[]'::jsonb)
  into items
  from public.matmove_emergency_incidents i
  left join public.profiles p on p.id=i.customer_id
  left join auth.users u on u.id=i.customer_id
  left join public.bookings b on b.id=i.booking_id
  where p_status='all' or i.status=p_status;
  return jsonb_build_object('actor_id',actor,'items',items);
end;
$function$;

create or replace function public.matmove_emergency_admin_messages(p_incident_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare actor uuid:=public.matmove_emergency_admin_actor(); incident public.matmove_emergency_incidents%rowtype; items jsonb;
begin
  select * into incident from public.matmove_emergency_incidents where id=p_incident_id;
  if not found then raise exception 'NOT_FOUND: Emergency incident not found.'; end if;
  update public.matmove_emergency_messages set read_at=clock_timestamp()
    where incident_id=incident.id and sender_type='customer' and read_at is null;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',m.id,'sender_type',m.sender_type,'body',m.body,'created_at',m.created_at,'read_at',m.read_at
  ) order by m.created_at,m.id),'[]'::jsonb) into items
  from public.matmove_emergency_messages m where m.incident_id=incident.id;
  return jsonb_build_object('actor_id',actor,'incident',jsonb_build_object(
    'id',incident.id,'incident_number',incident.incident_number::text,'customer_id',incident.customer_id,
    'priority',incident.priority,'status',incident.status,'assigned_to',incident.assigned_to
  ),'messages',items);
end;
$function$;

create or replace function public.matmove_emergency_admin_update(
  p_incident_id uuid,p_status text,p_assigned_to uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare actor uuid:=public.matmove_emergency_admin_actor(); incident public.matmove_emergency_incidents%rowtype;
begin
  if p_incident_id is null or coalesce(p_status,'') not in ('new','acknowledged','in_progress','resolved') then
    raise exception 'INVALID: Choose a valid incident status.';
  end if;
  if p_assigned_to is not null and not exists(
    select 1 from public.matmove_staff_access a where a.id=p_assigned_to and a.is_active
      and coalesce(to_jsonb(a)->>'removed_at','')=''
      and (a.is_owner or a.permissions ? 'support')
  ) then
    raise exception 'INVALID: Assign the incident to an active Support administrator.';
  end if;
  update public.matmove_emergency_incidents set status=p_status,assigned_to=p_assigned_to,
    resolved_at=case when p_status='resolved' then clock_timestamp() else null end,updated_at=clock_timestamp()
  where id=p_incident_id returning * into incident;
  if not found then raise exception 'NOT_FOUND: Emergency incident not found.'; end if;
  return jsonb_build_object('actor_id',actor,'id',incident.id,'status',incident.status,'assigned_to',incident.assigned_to,
    'updated_at',incident.updated_at,'resolved_at',incident.resolved_at);
end;
$function$;


create or replace function public.matmove_emergency_admin_events(p_incident_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare actor uuid:=public.matmove_emergency_admin_actor(); items jsonb;
begin
  if not exists(select 1 from public.matmove_emergency_incidents where id=p_incident_id) then
    raise exception 'NOT_FOUND: Emergency incident not found.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',e.id,'actor_id',e.actor_id,'actor_type',e.actor_type,'event_type',e.event_type,
    'old_status',e.old_status,'new_status',e.new_status,'old_assigned_to',e.old_assigned_to,
    'new_assigned_to',e.new_assigned_to,'details',e.details,'created_at',e.created_at
  ) order by e.created_at desc),'[]'::jsonb) into items
  from public.matmove_emergency_events e where e.incident_id=p_incident_id;
  return jsonb_build_object('actor_id',actor,'items',items);
end;
$function$;

create or replace function public.matmove_emergency_admin_reply(
  p_incident_id uuid,p_request_key uuid,p_body text,p_status text default 'acknowledged'
)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare actor uuid:=public.matmove_emergency_admin_actor(); clean_body text:=btrim(p_body);
  incident public.matmove_emergency_incidents%rowtype; message public.matmove_emergency_messages%rowtype;
begin
  if p_incident_id is null or p_request_key is null or clean_body is null or length(clean_body) not between 1 and 2000
    or coalesce(p_status,'') not in ('acknowledged','in_progress','resolved') then
    raise exception 'INVALID: Enter a reply and choose a valid incident status.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_incident_id::text||':'||actor::text||':'||p_request_key::text,0));
  select * into incident from public.matmove_emergency_incidents where id=p_incident_id for update;
  if not found then raise exception 'NOT_FOUND: Emergency incident not found.'; end if;
  select * into message from public.matmove_emergency_messages
    where incident_id=incident.id and sender_id=actor and request_key=p_request_key;
  if found then
    if message.body is distinct from clean_body then raise exception 'CONFLICT: This incident reply key belongs to different content.'; end if;
    return jsonb_build_object('id',message.id,'incident_id',incident.id,'status',incident.status,'created_at',message.created_at);
  end if;
  insert into public.matmove_emergency_messages(incident_id,sender_id,sender_type,request_key,body)
    values(incident.id,actor,'admin',p_request_key,clean_body) returning * into message;
  update public.matmove_emergency_incidents set status=p_status,
    resolved_at=case when p_status='resolved' then clock_timestamp() else null end,
    updated_at=clock_timestamp() where id=incident.id;
  insert into public.matmove_emergency_events(incident_id,actor_id,actor_type,event_type,details)
    values(incident.id,actor,'admin','admin_reply',jsonb_build_object('message_id',message.id));
  return jsonb_build_object('id',message.id,'incident_id',incident.id,'status',p_status,'created_at',message.created_at);
end;
$function$;

revoke all on function public.matmove_emergency_customer_actor() from public,anon,authenticated;
revoke all on function public.matmove_emergency_admin_actor() from public,anon,authenticated;
revoke all on function public.matmove_emergency_public_support_contact() from public,anon,authenticated;
revoke all on function public.matmove_emergency_log_incident_update() from public,anon,authenticated;
revoke all on function public.matmove_emergency_customer_open(uuid,text,text,text,uuid,double precision,double precision) from public,anon,authenticated;
revoke all on function public.matmove_emergency_customer_list() from public,anon,authenticated;
revoke all on function public.matmove_emergency_customer_messages(uuid) from public,anon,authenticated;
revoke all on function public.matmove_emergency_customer_message(uuid,uuid,text) from public,anon,authenticated;
revoke all on function public.matmove_emergency_admin_list(text) from public,anon,authenticated;
revoke all on function public.matmove_emergency_admin_messages(uuid) from public,anon,authenticated;
revoke all on function public.matmove_emergency_admin_events(uuid) from public,anon,authenticated;
revoke all on function public.matmove_emergency_admin_update(uuid,text,uuid) from public,anon,authenticated;
revoke all on function public.matmove_emergency_admin_reply(uuid,uuid,text,text) from public,anon,authenticated;

grant execute on function public.matmove_emergency_public_support_contact() to authenticated;
grant execute on function public.matmove_emergency_customer_open(uuid,text,text,text,uuid,double precision,double precision) to authenticated;
grant execute on function public.matmove_emergency_customer_list() to authenticated;
grant execute on function public.matmove_emergency_customer_messages(uuid) to authenticated;
grant execute on function public.matmove_emergency_customer_message(uuid,uuid,text) to authenticated;
grant execute on function public.matmove_emergency_admin_list(text) to authenticated;
grant execute on function public.matmove_emergency_admin_messages(uuid) to authenticated;
grant execute on function public.matmove_emergency_admin_events(uuid) to authenticated;
grant execute on function public.matmove_emergency_admin_update(uuid,text,uuid) to authenticated;
grant execute on function public.matmove_emergency_admin_reply(uuid,uuid,text,text) to authenticated;

do $publication$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='matmove_emergency_incidents') then
      alter publication supabase_realtime add table public.matmove_emergency_incidents;
    end if;
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='matmove_emergency_messages') then
      alter publication supabase_realtime add table public.matmove_emergency_messages;
    end if;
  end if;
end;
$publication$;

notify pgrst,'reload schema';
commit;
