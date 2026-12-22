begin;

-- One durable, private email event is created only after a financial record is final.
create table if not exists public.matmove_transaction_email_outbox (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  event_type text not null check (event_type in (
    'wallet_topup',
    'wallet_transfer_sent',
    'wallet_transfer_received',
    'received_payment',
    'merchant_payment_sent',
    'merchant_payment_received',
    'wallet_withdrawal',
    'purchase',
    'ride_payment_sent',
    'ride_payment_received'
  )),
  recipient_user_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency in ('SLE','USD')),
  reference text not null,
  status text not null default 'pending' check (status in ('pending','processing','sent','skipped','failed')),
  attempts integer not null default 0 check (attempts between 0 and 100),
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  resend_email_id text,
  last_error_code text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists matmove_transaction_email_outbox_pending_idx
  on public.matmove_transaction_email_outbox (next_attempt_at, created_at)
  where status in ('pending','processing');
create index if not exists matmove_transaction_email_outbox_recipient_idx
  on public.matmove_transaction_email_outbox (recipient_user_id, created_at desc);

alter table public.matmove_transaction_email_outbox enable row level security;
revoke all on public.matmove_transaction_email_outbox from public, anon, authenticated;
grant select, insert, update, delete on public.matmove_transaction_email_outbox to service_role;

-- A proper MatMove record for user-to-user wallet transfers. It is created before
-- contacting Monime and subsequently moved to completed only after receipt matching.
create table if not exists public.matmove_wallet_transfers (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique default (
    'MM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16))
  ),
  user_id uuid not null,
  recipient_user_id uuid not null,
  wallet_id uuid not null references public.wallets(id) on delete restrict,
  recipient_wallet_id uuid not null references public.wallets(id) on delete restrict,
  source_financial_account_id text not null,
  destination_financial_account_id text not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency in ('SLE','USD')),
  idempotency_key text not null unique,
  provider_transfer_id text unique,
  provider_status text,
  status text not null default 'initiated' check (status in (
    'initiated','pending','processing','completed','failed','review_required'
  )),
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  failed_at timestamptz,
  check (user_id <> recipient_user_id),
  check (wallet_id <> recipient_wallet_id),
  check (source_financial_account_id <> destination_financial_account_id)
);
create index if not exists matmove_wallet_transfers_sender_idx
  on public.matmove_wallet_transfers (user_id, created_at desc);
create index if not exists matmove_wallet_transfers_recipient_idx
  on public.matmove_wallet_transfers (recipient_user_id, created_at desc);
create index if not exists matmove_wallet_transfers_provider_idx
  on public.matmove_wallet_transfers (provider_transfer_id)
  where provider_transfer_id is not null;

alter table public.matmove_wallet_transfers enable row level security;
revoke all on public.matmove_wallet_transfers from public, anon, authenticated;
grant select, insert, update on public.matmove_wallet_transfers to service_role;

create or replace function public.matmove_queue_transaction_email(
  p_event_key text,
  p_event_type text,
  p_recipient_user_id uuid,
  p_amount_minor bigint,
  p_currency text,
  p_reference text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_event_key is null or length(p_event_key) > 200
     or p_event_type is null
     or p_recipient_user_id is null
     or p_amount_minor is null or p_amount_minor <= 0
     or p_currency is null or p_currency not in ('SLE','USD')
     or p_reference is null or length(p_reference) > 120 then
    return;
  end if;

  insert into public.matmove_transaction_email_outbox (
    event_key,event_type,recipient_user_id,amount_minor,currency,reference
  ) values (
    p_event_key,p_event_type,p_recipient_user_id,p_amount_minor,p_currency,p_reference
  )
  on conflict (event_key) do nothing;
end;
$function$;

create or replace function public.matmove_transaction_email_claim(p_limit integer default 10)
returns setof public.matmove_transaction_email_outbox
language sql
security definer
set search_path = ''
as $function$
  with picked as (
    select e.id
    from public.matmove_transaction_email_outbox e
    where (
      (e.status = 'pending' and e.next_attempt_at <= clock_timestamp())
      or
      (e.status = 'processing' and e.locked_at < clock_timestamp() - interval '10 minutes')
    )
    order by e.next_attempt_at, e.created_at
    for update skip locked
    limit greatest(1, least(coalesce(p_limit,10),50))
  ),
  claimed as (
    update public.matmove_transaction_email_outbox e
    set status = 'processing',
        attempts = e.attempts + 1,
        locked_at = clock_timestamp(),
        updated_at = clock_timestamp()
    from picked
    where e.id = picked.id
    returning e.*
  )
  select * from claimed;
$function$;

create or replace function public.matmove_transaction_email_topup_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'completed'
     and new.transaction_type = 'wallet_topup'
     and new.user_id is not null then
    if tg_op = 'INSERT' or old.status is distinct from 'completed' then
      perform public.matmove_queue_transaction_email(
        'wallet-topup:' || new.id::text,
        'wallet_topup',
        new.user_id,
        round(new.amount * 100)::bigint,
        new.currency,
        'MM-' || upper(substr(replace(new.id::text,'-',''),1,16))
      );
    end if;
  end if;
  return new;
end;
$function$;

create or replace function public.matmove_transaction_email_received_payment_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.state = 'completed'
     and (tg_op = 'INSERT' or old.state is distinct from 'completed') then
    perform public.matmove_queue_transaction_email(
      'received-payment:' || new.id::text,
      'received_payment',
      new.owner_user_id,
      new.amount_minor,
      new.currency,
      new.reference
    );
  end if;
  return new;
end;
$function$;

create or replace function public.matmove_transaction_email_merchant_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  merchant_amount_minor bigint;
begin
  if new.state = 'completed'
     and (tg_op = 'INSERT' or old.state is distinct from 'completed') then
    select amount_minor into merchant_amount_minor
    from public.matmove_merchant_payment_legs
    where payment_id = new.id and kind = 'merchant' and status = 'completed'
    limit 1;

    perform public.matmove_queue_transaction_email(
      'merchant-payment-sent:' || new.id::text,
      'merchant_payment_sent',
      new.rider_id,
      new.total_minor,
      'SLE',
      'MM-' || upper(substr(replace(new.id::text,'-',''),1,16))
    );

    -- Notify the merchant with the amount actually transferred to their account,
    -- not the rider's gross checkout total (which also includes platform fees).
    if merchant_amount_minor is not null then
      perform public.matmove_queue_transaction_email(
        'merchant-payment-received:' || new.id::text,
        'merchant_payment_received',
        new.merchant_id,
        merchant_amount_minor,
        'SLE',
        'MM-' || upper(substr(replace(new.id::text,'-',''),1,16))
      );
    end if;
  end if;
  return new;
end;
$function$;

create or replace function public.matmove_transaction_email_purchase_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.state = 'completed'
     and new.fulfilled_at is not null
     and (tg_op = 'INSERT'
          or old.state is distinct from 'completed'
          or old.fulfilled_at is null) then
    perform public.matmove_queue_transaction_email(
      'purchase-payment:' || new.id::text,
      'purchase',
      new.user_id,
      new.amount_minor,
      new.currency,
      'MM-' || upper(substr(replace(new.id::text,'-',''),1,16))
    );
  end if;
  return new;
end;
$function$;

create or replace function public.matmove_transaction_email_withdrawal_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  wallet_currency text;
begin
  if new.state = 'completed'
     and (tg_op = 'INSERT' or old.state is distinct from 'completed') then
    select w.currency into wallet_currency
    from public.wallets w where w.id = new.wallet_id;
    if wallet_currency in ('SLE','USD') then
      perform public.matmove_queue_transaction_email(
        'wallet-withdrawal:' || new.id::text,
        'wallet_withdrawal',
        new.user_id,
        new.amount_minor,
        wallet_currency,
        'MM-' || upper(substr(replace(new.id::text,'-',''),1,16))
      );
    end if;
  end if;
  return new;
end;
$function$;

create or replace function public.matmove_transaction_email_ride_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  -- ride_payments contains digital SLE wallet settlement only. Cash rides use
  -- a separate confirmation workflow and are deliberately excluded.
  if new.state = 'released'
     and (tg_op = 'INSERT' or old.state is distinct from 'released') then
    perform public.matmove_queue_transaction_email(
      'ride-payment-sent:' || new.booking_id::text,
      'ride_payment_sent',
      new.payer_id,
      new.fare_minor,
      'SLE',
      'MM-RIDE-' || upper(substr(replace(new.booking_id::text,'-',''),1,12))
    );
    if new.driver_id is not null then
      perform public.matmove_queue_transaction_email(
        'ride-payment-received:' || new.booking_id::text,
        'ride_payment_received',
        new.driver_id,
        new.driver_minor,
        'SLE',
        'MM-RIDE-' || upper(substr(replace(new.booking_id::text,'-',''),1,12))
      );
    end if;
  end if;
  return new;
end;
$function$;

create or replace function public.matmove_transaction_email_wallet_transfer_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'completed'
     and (tg_op = 'INSERT' or old.status is distinct from 'completed') then
    perform public.matmove_queue_transaction_email(
      'wallet-transfer-sent:' || new.id::text,
      'wallet_transfer_sent',
      new.user_id,
      new.amount_minor,
      new.currency,
      new.reference_code
    );
    perform public.matmove_queue_transaction_email(
      'wallet-transfer-received:' || new.id::text,
      'wallet_transfer_received',
      new.recipient_user_id,
      new.amount_minor,
      new.currency,
      new.reference_code
    );
  end if;
  return new;
end;
$function$;

drop trigger if exists matmove_transaction_email_topup on public.payment_transactions;
create trigger matmove_transaction_email_topup
after insert or update on public.payment_transactions
for each row execute function public.matmove_transaction_email_topup_trigger();

drop trigger if exists matmove_transaction_email_received_payment on public.matmove_received_payments;
create trigger matmove_transaction_email_received_payment
after insert or update on public.matmove_received_payments
for each row execute function public.matmove_transaction_email_received_payment_trigger();

drop trigger if exists matmove_transaction_email_merchant on public.matmove_merchant_payments;
create trigger matmove_transaction_email_merchant
after insert or update on public.matmove_merchant_payments
for each row execute function public.matmove_transaction_email_merchant_trigger();

drop trigger if exists matmove_transaction_email_purchase on public.matmove_purchase_payments;
create trigger matmove_transaction_email_purchase
after insert or update on public.matmove_purchase_payments
for each row execute function public.matmove_transaction_email_purchase_trigger();

drop trigger if exists matmove_transaction_email_withdrawal on public.matmove_withdrawals;
create trigger matmove_transaction_email_withdrawal
after insert or update on public.matmove_withdrawals
for each row execute function public.matmove_transaction_email_withdrawal_trigger();

drop trigger if exists matmove_transaction_email_ride on public.ride_payments;
create trigger matmove_transaction_email_ride
after insert or update on public.ride_payments
for each row execute function public.matmove_transaction_email_ride_trigger();

drop trigger if exists matmove_transaction_email_wallet_transfer on public.matmove_wallet_transfers;
create trigger matmove_transaction_email_wallet_transfer
after insert or update on public.matmove_wallet_transfers
for each row execute function public.matmove_transaction_email_wallet_transfer_trigger();

revoke all on function public.matmove_queue_transaction_email(text,text,uuid,bigint,text,text) from public, anon, authenticated;
revoke all on function public.matmove_transaction_email_claim(integer) from public, anon, authenticated;
revoke all on function public.matmove_transaction_email_topup_trigger() from public, anon, authenticated;
revoke all on function public.matmove_transaction_email_received_payment_trigger() from public, anon, authenticated;
revoke all on function public.matmove_transaction_email_merchant_trigger() from public, anon, authenticated;
revoke all on function public.matmove_transaction_email_purchase_trigger() from public, anon, authenticated;
revoke all on function public.matmove_transaction_email_withdrawal_trigger() from public, anon, authenticated;
revoke all on function public.matmove_transaction_email_ride_trigger() from public, anon, authenticated;
revoke all on function public.matmove_transaction_email_wallet_transfer_trigger() from public, anon, authenticated;
grant execute on function public.matmove_transaction_email_claim(integer) to service_role;

-- The scheduler uses the already-provisioned Vault secret that matches Vercel CRON_SECRET.
do $schedule$
declare
  existing_job bigint;
begin
  select jobid into existing_job
  from cron.job
  where jobname = 'matmove-transaction-email-worker-v1';

  if existing_job is not null then
    perform cron.unschedule(existing_job);
  end if;

  perform cron.schedule(
    'matmove-transaction-email-worker-v1',
    '* * * * *',
    $command$
      select net.http_post(
        url := 'https://matmove.space/api/get-live-wallet?action=transaction_email_reconcile',
        headers := jsonb_build_object(
          'Content-Type','application/json',
          'Authorization','Bearer ' || (
            select decrypted_secret
            from vault.decrypted_secrets
            where name = 'matmove_cron_secret'
            limit 1
          )
        ),
        body := '{}'::jsonb,
        timeout_milliseconds := 60000
      );
    $command$
  );
end;
$schedule$;

commit;
