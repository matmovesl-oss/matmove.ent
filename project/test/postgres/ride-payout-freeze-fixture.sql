CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;

CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

CREATE FUNCTION auth.uid()
RETURNS uuid
LANGUAGE sql STABLE
AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated, service_role;

CREATE FUNCTION public.matmove_admin_can(text)
RETURNS boolean
LANGUAGE sql STABLE
AS $$ SELECT true $$;

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  role text,
  kyc_status text,
  is_wallet_frozen boolean NOT NULL DEFAULT false
);

CREATE TABLE public.wallets (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  currency text NOT NULL,
  monime_account_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_frozen boolean DEFAULT false
);

CREATE TABLE public.bookings (
  id uuid PRIMARY KEY,
  driver_id uuid
);

CREATE TABLE public.ride_payments (
  booking_id uuid PRIMARY KEY,
  payer_id uuid NOT NULL,
  driver_id uuid NOT NULL,
  state text NOT NULL,
  fare_minor bigint NOT NULL,
  driver_minor bigint NOT NULL,
  escrow_account text NOT NULL,
  driver_account text NOT NULL
);

CREATE TABLE public.ride_payment_transfers (
  booking_id uuid NOT NULL,
  kind text NOT NULL,
  amount_minor bigint NOT NULL DEFAULT 8500,
  source_account text NOT NULL DEFAULT 'fac-escrow',
  destination_account text NOT NULL DEFAULT 'fac-driver',
  request_key text NOT NULL DEFAULT gen_random_uuid()::text,
  provider_id text,
  status text NOT NULL DEFAULT 'ready',
  attempted_at timestamptz,
  error text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (booking_id, kind)
);

CREATE TABLE public.matmove_staff_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL,
  target_id uuid NOT NULL,
  action text NOT NULL,
  details jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL,
  action text NOT NULL,
  resource_type text NOT NULL,
  resource_id uuid,
  target_profile_id uuid,
  before_data jsonb,
  after_data jsonb,
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Install existing signatures and grants before applying the reviewed
-- CREATE OR REPLACE definitions. The migration must preserve these ACLs.
CREATE FUNCTION public.claim_ride_transfer(p_booking_id uuid, p_kind text)
RETURNS jsonb
LANGUAGE sql
AS $$ SELECT NULL::jsonb $$;

CREATE FUNCTION public.matmove_admin_set_wallet_frozen(
  p_wallet_id uuid,
  p_is_frozen boolean,
  p_reason text DEFAULT 'Admin wallet freeze'::text
)
RETURNS jsonb
LANGUAGE sql SECURITY DEFINER
AS $$ SELECT '{}'::jsonb $$;

CREATE FUNCTION public.admin_set_wallet_active(
  p_wallet_id uuid,
  p_is_active boolean,
  p_reason text DEFAULT NULL::text
)
RETURNS jsonb
LANGUAGE sql SECURITY DEFINER
AS $$ SELECT '{}'::jsonb $$;

REVOKE ALL ON FUNCTION public.claim_ride_transfer(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ride_transfer(uuid, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.matmove_admin_set_wallet_frozen(uuid, boolean, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.matmove_admin_set_wallet_frozen(uuid, boolean, text)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_set_wallet_active(uuid, boolean, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_wallet_active(uuid, boolean, text)
  TO authenticated, service_role;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
