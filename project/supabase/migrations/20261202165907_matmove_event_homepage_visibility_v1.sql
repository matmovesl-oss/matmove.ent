begin;

alter table public.platform_events
  add column if not exists homepage_post_id uuid,
  add column if not exists publish_to_homepage boolean not null default false;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.platform_events'::regclass
      and conname = 'platform_events_homepage_post_id_fkey'
  ) then
    alter table public.platform_events
      add constraint platform_events_homepage_post_id_fkey
      foreign key (homepage_post_id) references public.matmove_homepage_posts(id)
      on delete set null;
  end if;
end $$;

create or replace function public.matmove_admin_event_homepage(
  p_actor uuid,
  p_event_id uuid,
  p_publish boolean,
  p_image_path text default null
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  e public.platform_events%rowtype;
  p public.matmove_homepage_posts%rowtype;
  v_summary text;
  v_body text;
  v_expiry timestamptz;
  v_active_count integer;
begin
  if p_actor is null or p_actor <> auth.uid()
     or not public.matmove_admin_can('events.overview') then
    raise exception 'FORBIDDEN: Events overview permission required.';
  end if;

  select * into e from public.platform_events where id = p_event_id for update;
  if not found then raise exception 'NOT_FOUND: Event not found.'; end if;

  if not p_publish or not e.is_active then
    if e.homepage_post_id is not null then
      update public.matmove_homepage_posts
        set status = 'draft', version = version + 1,
            updated_by = p_actor, updated_at = clock_timestamp()
        where id = e.homepage_post_id and status <> 'archived';
    end if;
    update public.platform_events
      set publish_to_homepage = false
      where id = e.id;
    return jsonb_build_object('event_id', e.id, 'published', false, 'post_id', e.homepage_post_id);
  end if;

  if e.event_date <= clock_timestamp() then
    raise exception 'INVALID: A past event cannot be published to the customer homepage.';
  end if;

  v_expiry := e.event_date + interval '1 day';
  v_summary := left(coalesce(nullif(btrim(e.description), ''), e.title), 180);
  if char_length(v_summary) < 10 then
    v_summary := rpad(v_summary, 10, ' ');
  end if;
  v_body := coalesce(nullif(btrim(e.description), ''), e.title || ' at ' || e.venue);

  if e.homepage_post_id is null then
    select count(*) into v_active_count
      from public.matmove_homepage_posts
      where status = 'published' and deleted_at is null
        and (expires_at is null or expires_at > clock_timestamp());
    if v_active_count >= 3 then
      raise exception 'HOMEPAGE_LIMIT: Unpublish or expire a homepage post before publishing this event.';
    end if;

    insert into public.matmove_homepage_posts(
      id, title, summary, body, image_path, status, starts_at, expires_at,
      display_order, created_by, updated_by
    ) values (
      gen_random_uuid(), e.title, v_summary, v_body, p_image_path, 'published',
      clock_timestamp(), v_expiry, 0, p_actor, p_actor
    ) returning * into p;

    update public.platform_events
      set homepage_post_id = p.id, publish_to_homepage = true
      where id = e.id;
  else
    select * into p from public.matmove_homepage_posts
      where id = e.homepage_post_id for update;
    if not found then
      update public.platform_events set homepage_post_id = null where id = e.id;
      select count(*) into v_active_count
        from public.matmove_homepage_posts
        where status = 'published' and deleted_at is null
          and (expires_at is null or expires_at > clock_timestamp());
      if v_active_count >= 3 then
        raise exception 'HOMEPAGE_LIMIT: Unpublish or expire a homepage post before publishing this event.';
      end if;
      insert into public.matmove_homepage_posts(
        id, title, summary, body, image_path, status, starts_at, expires_at,
        display_order, created_by, updated_by
      ) values (
        gen_random_uuid(), e.title, v_summary, v_body, p_image_path, 'published',
        clock_timestamp(), v_expiry, 0, p_actor, p_actor
      ) returning * into p;
      update public.platform_events set homepage_post_id = p.id where id = e.id;
    else
      update public.matmove_homepage_posts
        set title = e.title, summary = v_summary, body = v_body,
            image_path = coalesce(p_image_path, image_path),
            status = 'published', starts_at = clock_timestamp(), expires_at = v_expiry,
            version = version + 1, updated_by = p_actor, updated_at = clock_timestamp()
        where id = p.id returning * into p;
    end if;
    update public.platform_events set publish_to_homepage = true where id = e.id;
  end if;

  return jsonb_build_object('event_id', e.id, 'published', true, 'post_id', p.id, 'post_version', p.version);
end;
$function$;

revoke all on function public.matmove_admin_event_homepage(uuid,uuid,boolean,text) from public, anon;
grant execute on function public.matmove_admin_event_homepage(uuid,uuid,boolean,text) to authenticated;

commit;