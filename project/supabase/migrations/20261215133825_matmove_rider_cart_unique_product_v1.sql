-- Keep one cart row per rider and product while preserving existing selected quantities.
begin;

lock table public.cart_items in access exclusive mode;

do $preflight$
begin
  if exists (
    select 1 from public.cart_items
    where rider_id is null or product_id is null or quantity is null or quantity < 1
  ) then
    raise exception 'Cart contains invalid ownership, product or quantity values; resolve them before enforcing unique cart items.';
  end if;

  if exists (
    select 1
    from public.cart_items
    group by rider_id, product_id
    having sum(quantity::bigint) > 2147483647
  ) then
    raise exception 'A duplicate cart quantity exceeds the supported integer range.';
  end if;
end
$preflight$;

-- Merge old repeated taps into the earliest row, retaining their combined quantity.
with ranked as (
  select
    id,
    sum(quantity::bigint) over (partition by rider_id, product_id)::integer as combined_quantity,
    row_number() over (
      partition by rider_id, product_id
      order by created_at asc nulls last, id asc
    ) as row_number
  from public.cart_items
)
update public.cart_items as cart
set quantity = ranked.combined_quantity
from ranked
where cart.id = ranked.id
  and ranked.row_number = 1
  and cart.quantity is distinct from ranked.combined_quantity;

with ranked as (
  select
    id,
    row_number() over (
      partition by rider_id, product_id
      order by created_at asc nulls last, id asc
    ) as row_number
  from public.cart_items
)
delete from public.cart_items as cart
using ranked
where cart.id = ranked.id
  and ranked.row_number > 1;

alter table public.cart_items
  alter column rider_id set not null,
  alter column product_id set not null,
  alter column quantity set not null;

do $constraint$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.cart_items'::regclass
      and conname = 'cart_items_quantity_positive'
  ) then
    alter table public.cart_items
      add constraint cart_items_quantity_positive check (quantity > 0);
  end if;
end
$constraint$;

create unique index if not exists cart_items_rider_product_key
  on public.cart_items (rider_id, product_id);

notify pgrst, 'reload schema';
commit;
