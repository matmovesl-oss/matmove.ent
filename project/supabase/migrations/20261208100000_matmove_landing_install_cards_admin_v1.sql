-- MatMove public landing install cards: Admin-managed visibility for slide seven.
begin;

create table if not exists public.matmove_landing_install_cards (
  platform text primary key check (platform in ('android','ios')),
  enabled boolean not null default true,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.matmove_landing_install_cards enable row level security;
revoke all on table public.matmove_landing_install_cards from anon, authenticated;
grant select on table public.matmove_landing_install_cards to anon, authenticated;

drop policy if exists matmove_landing_install_cards_public_read on public.matmove_landing_install_cards;
create policy matmove_landing_install_cards_public_read
  on public.matmove_landing_install_cards
  for select
  to anon, authenticated
  using (enabled is true);

insert into public.matmove_landing_install_cards (platform, enabled)
values ('android', true), ('ios', true)
on conflict (platform) do nothing;

create or replace function public.matmove_public_landing_install_cards()
returns jsonb
language sql
stable
security invoker
set search_path = pg_catalog, public
as $function$
  select coalesce(
    jsonb_agg(card.platform order by case card.platform when 'android' then 1 else 2 end),
    '[]'::jsonb
  )
  from public.matmove_landing_install_cards card
  where card.enabled is true;
$function$;

revoke all on function public.matmove_public_landing_install_cards() from public, anon, authenticated;
grant execute on function public.matmove_public_landing_install_cards() to anon, authenticated;

create or replace function public.matmove_admin_landing_install_cards(
  p_action text default 'list',
  p_platform text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_platform text := lower(btrim(coalesce(p_platform, '')));
  v_cards jsonb;
begin
  if auth.uid() is null or not public.matmove_admin_can('notifications') then
    raise exception 'FORBIDDEN: Homepage content management permission is required.';
  end if;

  if v_action not in ('list', 'add', 'delete') then
    raise exception 'INVALID: Unsupported install-card action.';
  end if;

  if v_action in ('add', 'delete') and v_platform not in ('android', 'ios') then
    raise exception 'INVALID: Select Android or iOS.';
  end if;

  if v_action = 'add' then
    insert into public.matmove_landing_install_cards (platform, enabled, updated_at)
    values (v_platform, true, clock_timestamp())
    on conflict (platform) do update
      set enabled = true,
          updated_at = clock_timestamp();
  elsif v_action = 'delete' then
    update public.matmove_landing_install_cards
       set enabled = false,
           updated_at = clock_timestamp()
     where platform = v_platform;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('platform', platform, 'enabled', enabled)
      order by case platform when 'android' then 1 else 2 end
    ),
    '[]'::jsonb
  )
  into v_cards
  from public.matmove_landing_install_cards;

  return jsonb_build_object('cards', v_cards);
end;
$function$;

revoke all on function public.matmove_admin_landing_install_cards(text, text) from public, anon, authenticated;
grant execute on function public.matmove_admin_landing_install_cards(text, text) to authenticated;

commit;
