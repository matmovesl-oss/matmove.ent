alter table public.merchant_storefronts
  add column if not exists latitude double precision,
  add column if not exists longitude double precision,
  add column if not exists delivery_enabled boolean not null default false,
  add column if not exists delivery_radius_km numeric(5,2) not null default 5.00;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.merchant_storefronts'::regclass
      and conname = 'merchant_storefronts_coordinate_pair_valid'
  ) then
    alter table public.merchant_storefronts
      add constraint merchant_storefronts_coordinate_pair_valid
      check (
        (latitude is null and longitude is null)
        or (
          latitude is not null
          and longitude is not null
          and latitude between -90 and 90
          and longitude between -180 and 180
        )
      );
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.merchant_storefronts'::regclass
      and conname = 'merchant_storefronts_delivery_radius_valid'
  ) then
    alter table public.merchant_storefronts
      add constraint merchant_storefronts_delivery_radius_valid
      check (delivery_radius_km between 0.50 and 50.00);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.merchant_storefronts'::regclass
      and conname = 'merchant_storefronts_delivery_requires_location'
  ) then
    alter table public.merchant_storefronts
      add constraint merchant_storefronts_delivery_requires_location
      check (
        delivery_enabled is false
        or (latitude is not null and longitude is not null)
      );
  end if;
end
$$;

comment on column public.merchant_storefronts.latitude is
  'Public business-location latitude used for customer-side nearby and delivery-area matching.';
comment on column public.merchant_storefronts.longitude is
  'Public business-location longitude used for customer-side nearby and delivery-area matching.';
comment on column public.merchant_storefronts.delivery_enabled is
  'True only when the merchant explicitly offers delivery from this storefront.';
comment on column public.merchant_storefronts.delivery_radius_km is
  'Merchant-declared straight-line delivery radius in kilometres, valid from 0.5 to 50 km.';

notify pgrst, 'reload schema';
