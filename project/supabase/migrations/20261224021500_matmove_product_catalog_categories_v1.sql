begin;

-- Product tags are additive: existing rows remain valid and keep their current data.
alter table public.products
  add column if not exists category text,
  add column if not exists subcategory text,
  add column if not exists subcategory_other text;

create or replace function public.matmove_catalog_valid_tag(
  p_category text,
  p_subcategory text,
  p_subcategory_other text
)
returns boolean
language sql
immutable
set search_path = pg_catalog, public
as $fn$
  select
    p_category is not null
    and p_category = btrim(p_category)
    and p_subcategory is not null
    and p_subcategory = btrim(p_subcategory)
    and case p_category
      when 'Food & Groceries' then p_subcategory = any(array['Grocery & supermarket','Fresh produce','Butchery & fish','Drinks & beverages','Other']::text[])
      when 'Restaurants & Food Service' then p_subcategory = any(array['Restaurant','Fast food','Cafe & coffee shop','Bakery & confectionery','Catering','Other']::text[])
      when 'Health & Pharmacy' then p_subcategory = any(array['Pharmacy','Medical supplies','Health & wellness','Other']::text[])
      when 'Electronics & Technology' then p_subcategory = any(array['Mobile phones & accessories','Computers & IT','Consumer electronics','Home appliances','Repairs & services','Other']::text[])
      when 'Fashion & Clothing' then p_subcategory = any(array['Clothing','Footwear','Bags & accessories','Tailoring','Other']::text[])
      when 'Beauty & Personal Care' then p_subcategory = any(array['Cosmetics & beauty products','Haircare & barber supplies','Salon & spa products','Other']::text[])
      when 'Home & Furniture' then p_subcategory = any(array['Furniture','Homeware','Kitchenware','Building & hardware','Other']::text[])
      when 'Automotive & Motor Parts' then p_subcategory = any(array['Spare parts','Tyres & batteries','Vehicle accessories','Automotive services','Other']::text[])
      when 'Books & Stationery' then p_subcategory = any(array['Books','School supplies','Office stationery','Printing services','Other']::text[])
      when 'Sports & Fitness' then p_subcategory = any(array['Sports goods','Fitness equipment','Outdoor & recreation','Other']::text[])
      when 'General Retail' then p_subcategory = any(array['Convenience retail','Household goods','Variety store','Other']::text[])
      when 'Professional & Local Services' then p_subcategory = any(array['Cleaning services','Repairs & maintenance','Business services','Other local services','Other']::text[])
      when 'Other Business' then p_subcategory = 'Other'
      else false
    end
    and case
      when p_subcategory = 'Other'
        then length(btrim(coalesce(p_subcategory_other, ''))) between 1 and 120
      else coalesce(btrim(p_subcategory_other), '') = ''
    end;
$fn$;

revoke all on function public.matmove_catalog_valid_tag(text, text, text) from public, anon, authenticated;

-- Return only the current merchant's approved primary business category.
-- KYC identity, contact and document details are never returned to the catalogue UI.
create or replace function public.matmove_catalog_merchant_business_category()
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_category text;
begin
  if auth.uid() is null or not public.matmove_catalog_is_merchant() then
    raise exception 'FORBIDDEN: Merchant customer access is required.';
  end if;

  select nullif(btrim(s.details->>'businessCategory'), '')
    into v_category
  from public.kyc_submissions s
  where s.profile_id = auth.uid()
    and s.target_role::text = 'merchant'
    and s.status::text = 'approved'
  order by coalesce(s.reviewed_at, s.submitted_at, s.created_at) desc nulls last
  limit 1;

  if v_category = any(array[
    'Food & Groceries',
    'Restaurants & Food Service',
    'Health & Pharmacy',
    'Electronics & Technology',
    'Fashion & Clothing',
    'Beauty & Personal Care',
    'Home & Furniture',
    'Automotive & Motor Parts',
    'Books & Stationery',
    'Sports & Fitness',
    'General Retail',
    'Professional & Local Services',
    'Other Business'
  ]::text[]) then
    return v_category;
  end if;

  return null;
end;
$fn$;

revoke all on function public.matmove_catalog_merchant_business_category() from public, anon;
grant execute on function public.matmove_catalog_merchant_business_category() to authenticated;

create or replace function public.matmove_catalog_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $fn$
begin
  if auth.uid() is not null
    and (new.merchant_id is distinct from auth.uid() or not public.matmove_catalog_is_merchant()) then
    raise exception 'FORBIDDEN: Only the owning merchant can change this product.';
  end if;

  if tg_op = 'UPDATE'
    and (new.id is distinct from old.id or new.merchant_id is distinct from old.merchant_id) then
    raise exception 'FORBIDDEN: Product identity and owner cannot change.';
  end if;

  if new.currency not in ('SLE','USD') or new.currency is null or new.is_available is null
    or new.price is null or new.price <= 0 or new.price > 999999999.99 or new.price <> round(new.price::numeric, 2)
    or nullif(btrim(new.name), '') is null or length(new.name) > 120
    or length(coalesce(new.description, '')) > 2000
    or not public.matmove_catalog_paths(new.merchant_id, new.image_paths) then
    raise exception 'INVALID: Check product name, price, currency and up to three owned uploaded images.';
  end if;

  -- New listings and category edits must always use the approved catalogue taxonomy.
  -- Untagged legacy rows can still receive unrelated system updates until their merchant edits them.
  if tg_op = 'INSERT'
    or new.category is distinct from old.category
    or new.subcategory is distinct from old.subcategory
    or new.subcategory_other is distinct from old.subcategory_other then
    if not public.matmove_catalog_valid_tag(new.category, new.subcategory, new.subcategory_other) then
      raise exception 'INVALID: Choose a valid product category and subcategory.';
    end if;
  end if;

  if tg_op = 'INSERT' then
    new.catalog_version := 0;
  else
    new.catalog_version := old.catalog_version + 1;
  end if;
  new.catalog_updated_at := clock_timestamp();
  return new;
end;
$fn$;

-- Replace the older untagged save endpoint so all new app saves carry validated tags.
drop function if exists public.matmove_catalog_save(uuid, bigint, text, numeric, text, text, text, text[], boolean);
drop function if exists public.matmove_catalog_save(uuid, bigint, text, numeric, text, text, text, text[], boolean, text, text, text);

create function public.matmove_catalog_save(
  p_id uuid,
  p_expected bigint,
  p_name text,
  p_price numeric,
  p_currency text,
  p_description text,
  p_whatsapp text,
  p_image_paths text[],
  p_available boolean,
  p_category text,
  p_subcategory text,
  p_subcategory_other text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  product public.products%rowtype;
  u uuid := auth.uid();
  v_subcategory_other text := case when p_subcategory = 'Other' then nullif(btrim(p_subcategory_other), '') else null end;
begin
  if not public.matmove_catalog_is_merchant() then
    raise exception 'FORBIDDEN: Merchant customer access is required.';
  end if;

  if p_id is null
    or p_available is null
    or p_currency is null
    or p_whatsapp is null
    or p_whatsapp !~ '^\+[1-9][0-9]{6,14}$'
    or p_expected < 0
    or not public.matmove_catalog_valid_tag(p_category, p_subcategory, p_subcategory_other) then
    raise exception 'INVALID: Check the product, category, subcategory and WhatsApp number.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 87192816));
  select * into product from public.products where id = p_id for update;

  if found then
    if product.merchant_id <> u then
      raise exception 'FORBIDDEN: Only the owning merchant can change this product.';
    end if;

    if p_expected is null then
      if product.name = btrim(p_name)
        and product.price = p_price
        and product.currency = p_currency
        and coalesce(product.description, '') = coalesce(btrim(p_description), '')
        and product.whatsapp_number = p_whatsapp
        and product.image_paths = p_image_paths
        and product.is_available = p_available
        and product.category = p_category
        and product.subcategory = p_subcategory
        and coalesce(product.subcategory_other, '') = coalesce(v_subcategory_other, '') then
        null; -- Original successful create retried with its exact UUID and payload.
      else
        raise exception 'CONFLICT: This product ID already has different details.';
      end if;
    else
      if product.catalog_version <> p_expected then
        raise exception 'CONFLICT: Product changed. Reload it before saving.';
      end if;

      update public.products
      set name = btrim(p_name),
        price = p_price,
        currency = p_currency,
        description = coalesce(btrim(p_description), ''),
        whatsapp_number = p_whatsapp,
        image_paths = p_image_paths,
        image_url = null,
        is_available = p_available,
        category = p_category,
        subcategory = p_subcategory,
        subcategory_other = v_subcategory_other
      where id = p_id
      returning * into product;
    end if;
  else
    if p_expected is not null then
      raise exception 'CONFLICT: Product is no longer available to edit.';
    end if;

    insert into public.products(
      id, merchant_id, name, price, currency, description,
      whatsapp_number, image_paths, is_available,
      category, subcategory, subcategory_other
    )
    values(
      p_id, u, btrim(p_name), p_price, p_currency, coalesce(btrim(p_description), ''),
      p_whatsapp, p_image_paths, p_available,
      p_category, p_subcategory, v_subcategory_other
    )
    returning * into product;
  end if;

  return jsonb_build_object(
    'id', product.id,
    'merchant_id', product.merchant_id,
    'name', product.name,
    'price', product.price::text,
    'currency', product.currency,
    'description', product.description,
    'whatsapp_number', product.whatsapp_number,
    'image_paths', product.image_paths,
    'image_url', product.image_url,
    'is_available', product.is_available,
    'category', product.category,
    'subcategory', product.subcategory,
    'subcategory_other', product.subcategory_other,
    'catalog_version', product.catalog_version::text,
    'catalog_updated_at', product.catalog_updated_at
  );
end;
$function$;

revoke all on function public.matmove_catalog_save(uuid, bigint, text, numeric, text, text, text, text[], boolean, text, text, text) from public, anon;
grant execute on function public.matmove_catalog_save(uuid, bigint, text, numeric, text, text, text, text[], boolean, text, text, text) to authenticated, service_role;

create index if not exists products_category_subcategory_available_idx
  on public.products (category, subcategory, created_at desc)
  where is_available is true and deleted_at is null;

commit;
