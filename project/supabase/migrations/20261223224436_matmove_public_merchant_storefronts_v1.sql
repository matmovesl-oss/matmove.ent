create table public.merchant_storefronts (
  merchant_id uuid primary key references public.profiles(id) on delete cascade,
  slug text not null unique,
  display_name text not null,
  description text not null default '',
  location_label text not null default '',
  whatsapp_number text,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint merchant_storefronts_slug_format
    check (slug = lower(slug) and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 48),
  constraint merchant_storefronts_display_name_length
    check (length(btrim(display_name)) between 2 and 100),
  constraint merchant_storefronts_description_length
    check (length(description) <= 600),
  constraint merchant_storefronts_location_length
    check (length(location_label) <= 120),
  constraint merchant_storefronts_whatsapp_format
    check (whatsapp_number is null or whatsapp_number ~ '^\\+[1-9][0-9]{6,14}
);

alter table public.merchant_storefronts enable row level security;

revoke all privileges on table public.merchant_storefronts
  from public, anon, authenticated;
grant select on table public.merchant_storefronts to anon, authenticated;
grant insert, update on table public.merchant_storefronts to authenticated;
grant all privileges on table public.merchant_storefronts to service_role;

drop policy if exists matmove_storefront_public_read on public.merchant_storefronts;
create policy matmove_storefront_public_read
  on public.merchant_storefronts
  for select
  to anon, authenticated
  using (is_published is true);

drop policy if exists matmove_storefront_owner_read on public.merchant_storefronts;
create policy matmove_storefront_owner_read
  on public.merchant_storefronts
  for select
  to authenticated
  using (merchant_id = (select auth.uid()) and public.matmove_catalog_is_merchant());

drop policy if exists matmove_storefront_owner_insert on public.merchant_storefronts;
create policy matmove_storefront_owner_insert
  on public.merchant_storefronts
  for insert
  to authenticated
  with check (merchant_id = (select auth.uid()) and public.matmove_catalog_is_merchant());

drop policy if exists matmove_storefront_owner_update on public.merchant_storefronts;
create policy matmove_storefront_owner_update
  on public.merchant_storefronts
  for update
  to authenticated
  using (merchant_id = (select auth.uid()) and public.matmove_catalog_is_merchant())
  with check (merchant_id = (select auth.uid()) and public.matmove_catalog_is_merchant());

comment on table public.merchant_storefronts is
  'Public-facing merchant storefront settings. Compliance and personal profile data stay private.';

notify pgrst, 'reload schema';
)
);

alter table public.merchant_storefronts enable row level security;

revoke all privileges on table public.merchant_storefronts
  from public, anon, authenticated;
grant select on table public.merchant_storefronts to anon, authenticated;
grant insert, update on table public.merchant_storefronts to authenticated;
grant all privileges on table public.merchant_storefronts to service_role;

drop policy if exists matmove_storefront_public_read on public.merchant_storefronts;
create policy matmove_storefront_public_read
  on public.merchant_storefronts
  for select
  to anon, authenticated
  using (is_published is true);

drop policy if exists matmove_storefront_owner_read on public.merchant_storefronts;
create policy matmove_storefront_owner_read
  on public.merchant_storefronts
  for select
  to authenticated
  using (merchant_id = (select auth.uid()) and public.matmove_catalog_is_merchant());

drop policy if exists matmove_storefront_owner_insert on public.merchant_storefronts;
create policy matmove_storefront_owner_insert
  on public.merchant_storefronts
  for insert
  to authenticated
  with check (merchant_id = (select auth.uid()) and public.matmove_catalog_is_merchant());

drop policy if exists matmove_storefront_owner_update on public.merchant_storefronts;
create policy matmove_storefront_owner_update
  on public.merchant_storefronts
  for update
  to authenticated
  using (merchant_id = (select auth.uid()) and public.matmove_catalog_is_merchant())
  with check (merchant_id = (select auth.uid()) and public.matmove_catalog_is_merchant());

comment on table public.merchant_storefronts is
  'Public-facing merchant storefront settings. Compliance and personal profile data stay private.';

notify pgrst, 'reload schema';
