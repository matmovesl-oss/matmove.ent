create or replace function public.matmove_guard_paid_order()
returns trigger
language plpgsql
set search_path = 'pg_catalog', 'public'
as $function$
begin
  if current_user not in ('postgres','service_role','supabase_admin') then
    if tg_op='UPDATE'
      and old.status in ('completed','cancelled')
      and new.status is distinct from old.status then
      raise exception 'Finalized orders cannot be reopened.';
    end if;

    if tg_op='INSERT' then
      if new.wallet_payment_id is not null
        or new.wallet_payment_status<>'unpaid'
        or new.wallet_product_id is not null then
        raise exception 'Wallet payment receipts require server authorization.';
      end if;
    elsif new.wallet_payment_id is distinct from old.wallet_payment_id
      or new.wallet_payment_status is distinct from old.wallet_payment_status
      or new.wallet_product_id is distinct from old.wallet_product_id then
      raise exception 'Wallet payment receipts require server authorization.';
    elsif old.wallet_payment_id is not null and (
      new.price is distinct from old.price
      or new.quantity is distinct from old.quantity
      or new.product_name is distinct from old.product_name
      or new.rider_id is distinct from old.rider_id
      or new.merchant_id is distinct from old.merchant_id
    ) then
      raise exception 'Paid order amounts and ownership cannot be changed.';
    end if;
  end if;
  return new;
end;
$function$;
