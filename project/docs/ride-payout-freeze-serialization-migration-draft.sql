-- REVIEW DRAFT ONLY. NOT A SUPABASE MIGRATION.
-- This SQL is kept in docs until the Supabase CLI can generate the canonical
-- migration file. Run from the project root:
--   supabase migration new matmove_ride_payout_freeze_serialization_v1
-- Then review and copy this content into the generated file. Do not execute
-- against Production until tests and approval are complete.
--
-- Source: live Production pg_get_functiondef output (read-only), 2026-12-13.
-- No tables or grants are added. CREATE OR REPLACE preserves the existing ACLs.
-- claim_ride_transfer must remain service_role-only.
--
-- Lock order:
--   Payout claim: transfer row -> profile row -> all SLE wallet rows.
--   Admin freeze: profile row -> wallet row -> non-locking unresolved-payout read.
-- The freeze check deliberately does not lock transfer rows. This avoids a
-- deadlock while the common profile lock establishes the race outcome:
--   * freeze wins -> subsequent claim sees frozen profile/wallet and fails;
--   * claim wins -> freeze waits, then sees the attempted unresolved payout.
--
-- An unresolved payout is a driver leg with attempted_at set and status in
-- pending, processing, review_required. Never retry an uncertain POST.

CREATE OR REPLACE FUNCTION public.claim_ride_transfer(p_booking_id uuid, p_kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  t public.ride_payment_transfers%rowtype;
  p public.ride_payments%rowtype;
  v_driver_profile public.profiles%rowtype;
  v_driver_wallet public.wallets%rowtype;
  v_driver_wallet_count bigint;
  v_assigned_driver_id uuid;
  can_create boolean := false;
begin
  select *
  into t
  from public.ride_payment_transfers
  where booking_id = p_booking_id
    and kind = p_kind
  for update;

  if not found then return null; end if;

  if t.status = 'ready'
    and t.attempted_at is null
  then
    if p_kind = 'hold' then
      select *
      into p
      from public.ride_payments
      where booking_id = p_booking_id;

      if exists (
        select 1
        from public.profiles
        where id in (p.payer_id, p.driver_id)
          and coalesce(is_wallet_frozen, false)
      )
      or exists (
        select 1
        from public.wallets
        where user_id in (p.payer_id, p.driver_id)
          and coalesce(is_frozen, false)
      )
      or not exists (
        select 1
        from public.profiles
        where id = p.driver_id
          and role = 'driver'
          and kyc_status = 'approved'
      )
      or not exists (
        select 1
        from public.profiles
        where id = p.payer_id
          and (
            role = 'rider'
            or (
              role = 'merchant'
              and kyc_status = 'approved'
            )
          )
      ) then
        raise exception
          'FORBIDDEN: Ride wallets must remain approved and unfrozen before escrow funding.';
      end if;

      if not exists (
        select 1
        from public.wallets
        where user_id = p.payer_id
          and currency = 'SLE'
          and coalesce(
            monime_account_id,
            metadata->>'monime_account_id'
          ) = p.payer_account
      )
      or not exists (
        select 1
        from public.wallets
        where user_id = p.driver_id
          and currency = 'SLE'
          and coalesce(
            monime_account_id,
            metadata->>'monime_account_id'
          ) = p.driver_account
      ) then
        raise exception
          'ACCOUNT_CHANGED: Ride wallet links changed. Contact support.';
      end if;
    elsif p_kind = 'driver' then
      -- Transfer row is locked above. Acquire profile then SLE wallet rows
      -- in the same order used by both Admin freeze RPCs.
      select *
      into p
      from public.ride_payments
      where booking_id = p_booking_id;

      if not found
        or p.driver_id is null
        or p.state not in ('releasing', 'refunding')
      then
        raise exception
          'INVALID_STATE: Driver transfer is not in a releasable payment state.';
      end if;

      select driver_id
      into v_assigned_driver_id
      from public.bookings
      where id = p_booking_id;

      if not found
        or v_assigned_driver_id is distinct from p.driver_id
      then
        raise exception
          'ACCOUNT_CHANGED: The booking driver no longer matches the payment driver.';
      end if;

      -- The stored transfer must still be addressed to the recorded driver
      -- from the recorded escrow account. Normal releases must match the
      -- ledger's 85% driver amount. The 50/5/45 dispute split must match the
      -- 5% award derived from the fare ledger; never trust the transfer row's
      -- amount as its own authority.
      if t.source_account is distinct from p.escrow_account
        or t.destination_account is distinct from p.driver_account
        or (
          p.state = 'releasing'
          and t.amount_minor is distinct from p.driver_minor
        )
        or (
          p.state = 'refunding'
          and t.amount_minor is distinct from floor(p.fare_minor::numeric * 0.05)::bigint
        )
      then
        raise exception
          'ACCOUNT_CHANGED: Driver transfer amount or financial-account pair no longer matches the ride ledger.';
      end if;

      select *
      into v_driver_profile
      from public.profiles
      where id = p.driver_id
      for update;

      if not found
        or v_driver_profile.role is distinct from 'driver'
        or v_driver_profile.kyc_status is distinct from 'approved'
        or coalesce(v_driver_profile.is_wallet_frozen, false)
      then
        raise exception
          'FORBIDDEN: Driver approval and an unfrozen profile are required before payout.';
      end if;

      -- Lock all SLE wallet rows in stable order, then require one exact
      -- account link before the server is allowed to POST to Monime.
      perform 1
      from public.wallets
      where user_id = p.driver_id
        and currency = 'SLE'
      order by id
      for update;

      select count(*)
      into v_driver_wallet_count
      from public.wallets
      where user_id = p.driver_id
        and currency = 'SLE';

      if v_driver_wallet_count <> 1 then
        raise exception
          'ACCOUNT_CHANGED: A unique SLE driver wallet is required before payout.';
      end if;

      select *
      into v_driver_wallet
      from public.wallets
      where user_id = p.driver_id
        and currency = 'SLE'
        and coalesce(
          monime_account_id,
          metadata->>'monime_account_id'
        ) = p.driver_account;

      if not found then
        raise exception
          'ACCOUNT_CHANGED: The stored driver SLE account link no longer matches.';
      end if;

      if coalesce(v_driver_wallet.is_frozen, false) then
        raise exception
          'FORBIDDEN: The driver SLE wallet is frozen.';
      end if;
    end if;

    can_create := true;

    update public.ride_payment_transfers
    set
      status = 'pending',
      attempted_at = now(),
      updated_at = now()
    where booking_id = p_booking_id
      and kind = p_kind
    returning * into t;

  elsif t.provider_id is null
    and t.status = 'pending'
    and t.attempted_at <
      now() - interval '2 minutes'
  then
    update public.ride_payment_transfers
    set
      status = 'review_required',
      error =
        'Uncertain transfer attempt. Reconcile with Monime before retrying.',
      updated_at = now()
    where booking_id = p_booking_id
      and kind = p_kind
    returning * into t;
  end if;

  return to_jsonb(t) ||
    jsonb_build_object('can_create', can_create);
end $function$;

CREATE OR REPLACE FUNCTION public.matmove_admin_set_wallet_frozen(p_wallet_id uuid, p_is_frozen boolean, p_reason text DEFAULT 'Admin wallet freeze'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  owner_id uuid;
  v_wallet public.wallets%ROWTYPE;
BEGIN
  IF NOT public.matmove_admin_can('financials') THEN
    RAISE EXCEPTION 'FORBIDDEN: Access denied for wallet management.';
  END IF;

  IF p_is_frozen IS NULL
    OR length(trim(coalesce(p_reason,''))) < 3
  THEN
    RAISE EXCEPTION 'INVALID: A freeze reason is required.';
  END IF;

  SELECT user_id INTO owner_id
  FROM public.wallets
  WHERE id = p_wallet_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Wallet not found.';
  END IF;

  -- Shared lock order: owner profile first, then wallet.
  PERFORM 1
  FROM public.profiles
  WHERE id = owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONFLICT: Wallet owner profile is missing.';
  END IF;

  SELECT * INTO v_wallet
  FROM public.wallets
  WHERE id = p_wallet_id
    AND user_id = owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'CONFLICT: Wallet ownership changed. Refresh first.';
  END IF;

  IF p_is_frozen
    AND NOT coalesce(v_wallet.is_frozen, false)
  THEN
    IF EXISTS (
      SELECT 1
      FROM public.ride_payments rp
      JOIN public.ride_payment_transfers t
        ON t.booking_id = rp.booking_id
      WHERE rp.driver_id = owner_id
        AND t.kind = 'driver'
        AND t.attempted_at IS NOT NULL
        AND t.status IN ('pending', 'processing', 'review_required')
    ) THEN
      RAISE EXCEPTION
        'PAYOUT_RECONCILIATION_REQUIRED: A driver payout is unresolved. Reconcile its Monime result before freezing this wallet.';
    END IF;
  END IF;

  UPDATE public.wallets
  SET is_frozen = p_is_frozen
  WHERE id = v_wallet.id;

  UPDATE public.profiles
  SET is_wallet_frozen = EXISTS (
    SELECT 1 FROM public.wallets
    WHERE user_id = owner_id
      AND coalesce(is_frozen, false)
  )
  WHERE id = owner_id;

  INSERT INTO public.matmove_staff_audit(
    actor_id, target_id, action, details
  )
  VALUES(
    auth.uid(), owner_id, 'WALLET_FREEZE',
    jsonb_build_object(
      'walletId', p_wallet_id,
      'frozen', p_is_frozen,
      'reason', p_reason
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'wallet_id', p_wallet_id,
    'is_frozen', p_is_frozen,
    'user_id', owner_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_wallet_active(p_wallet_id uuid, p_is_active boolean, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_admin_id uuid := auth.uid();
  v_owner_id uuid;
  v_wallet public.wallets%ROWTYPE;
  v_frozen boolean;
BEGIN
  IF v_admin_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT public.matmove_admin_can('financials') THEN
    RAISE EXCEPTION 'Admin authorization required';
  END IF;

  IF p_wallet_id IS NULL OR p_is_active IS NULL THEN
    RAISE EXCEPTION 'Wallet ID and active state are required';
  END IF;

  IF NULLIF(pg_catalog.btrim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'A reason is required for freezing or unfreezing a wallet';
  END IF;

  IF pg_catalog.length(p_reason) > 1000 THEN
    RAISE EXCEPTION 'Reason must be 1000 characters or fewer';
  END IF;

  -- Shared lock order: owner profile first, then wallet.
  SELECT user_id INTO v_owner_id
  FROM public.wallets
  WHERE id = p_wallet_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wallet not found';
  END IF;

  PERFORM 1
  FROM public.profiles
  WHERE id = v_owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wallet owner profile not found';
  END IF;

  SELECT * INTO v_wallet
  FROM public.wallets
  WHERE id = p_wallet_id
    AND user_id = v_owner_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wallet ownership changed. Refresh first.';
  END IF;

  v_frozen := NOT p_is_active;

  IF v_wallet.is_frozen IS NOT DISTINCT FROM v_frozen THEN
    RETURN pg_catalog.jsonb_build_object(
      'success', true,
      'changed', false,
      'wallet_id', v_wallet.id,
      'is_frozen', v_frozen
    );
  END IF;

  IF v_frozen THEN
    IF EXISTS (
      SELECT 1
      FROM public.ride_payments rp
      JOIN public.ride_payment_transfers t
        ON t.booking_id = rp.booking_id
      WHERE rp.driver_id = v_owner_id
        AND t.kind = 'driver'
        AND t.attempted_at IS NOT NULL
        AND t.status IN ('pending', 'processing', 'review_required')
    ) THEN
      RAISE EXCEPTION
        'PAYOUT_RECONCILIATION_REQUIRED: A driver payout is unresolved. Reconcile its Monime result before freezing this wallet.';
    END IF;
  END IF;

  UPDATE public.wallets
  SET is_frozen = v_frozen
  WHERE id = v_wallet.id;

  UPDATE public.profiles
  SET is_wallet_frozen = EXISTS (
    SELECT 1 FROM public.wallets
    WHERE user_id = v_owner_id
      AND coalesce(is_frozen, false)
  )
  WHERE id = v_owner_id;

  INSERT INTO public.admin_audit_logs (
    admin_id, action, resource_type, resource_id, target_profile_id,
    before_data, after_data, reason, metadata
  )
  VALUES (
    v_admin_id,
    CASE WHEN v_frozen THEN 'wallet.freeze' ELSE 'wallet.unfreeze' END,
    'wallet',
    v_wallet.id,
    v_wallet.user_id,
    pg_catalog.jsonb_build_object('is_frozen', v_wallet.is_frozen),
    pg_catalog.jsonb_build_object('is_frozen', v_frozen),
    pg_catalog.btrim(p_reason),
    pg_catalog.jsonb_build_object('currency', v_wallet.currency)
  );

  RETURN pg_catalog.jsonb_build_object(
    'success', true,
    'changed', true,
    'wallet_id', v_wallet.id,
    'user_id', v_wallet.user_id,
    'currency', v_wallet.currency,
    'is_frozen', v_frozen
  );
END;
$function$;
