#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must point to the disposable PostgreSQL CI service}"

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="$(mktemp -d)"
DRIVER_ID="30000000-0000-4000-8000-000000000001"
ADMIN_ID="30000000-0000-4000-8000-000000000002"
BOOKING_ID="30000000-0000-4000-8000-000000000003"
WALLET_ID="30000000-0000-4000-8000-000000000004"

cleanup() {
  rm -rf "$LOG_DIR"
}
trap cleanup EXIT

psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  --file "$PROJECT_DIR/test/postgres/ride-payout-freeze-fixture.sql"
psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  --file "$PROJECT_DIR/supabase/migrations/20261213174511_matmove_ride_payout_freeze_serialization_v1.sql"

wait_for_sleeping_session() {
  local app_name="$1"
  for _ in $(seq 1 100); do
    local active
    active="$(psql "$DATABASE_URL" --no-psqlrc --tuples-only --no-align \
      --command "SELECT count(*) FROM pg_stat_activity WHERE application_name = '$app_name' AND state = 'active' AND query ILIKE '%pg_sleep%';")"
    if [[ "$active" == "1" ]]; then
      return 0
    fi
    sleep 0.1
  done
  echo "Timed out waiting for PostgreSQL session $app_name to hold its transaction open." >&2
  return 1
}

reset_rows() {
  psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 <<SQL
UPDATE public.profiles SET is_wallet_frozen = false WHERE id = '$DRIVER_ID';
UPDATE public.wallets SET is_frozen = false WHERE id = '$WALLET_ID';
UPDATE public.ride_payment_transfers
SET status = 'ready', attempted_at = NULL, provider_id = NULL, error = NULL
WHERE booking_id = '$BOOKING_ID' AND kind = 'driver';
UPDATE public.ride_payments SET state = 'releasing' WHERE booking_id = '$BOOKING_ID';
SQL
}

assert_value() {
  local expected="$1"
  local sql="$2"
  local actual
  actual="$(psql "$DATABASE_URL" --no-psqlrc --tuples-only --no-align --command "$sql")"
  if [[ "$actual" != "$expected" ]]; then
    echo "Expected [$expected], received [$actual] for: $sql" >&2
    exit 1
  fi
}

psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 <<SQL
INSERT INTO public.profiles(id, role, kyc_status, is_wallet_frozen)
VALUES ('$DRIVER_ID', 'driver', 'approved', false);
INSERT INTO public.wallets(id, user_id, currency, monime_account_id, is_frozen)
VALUES ('$WALLET_ID', '$DRIVER_ID', 'SLE', 'fac-driver', false);
INSERT INTO public.bookings(id, driver_id) VALUES ('$BOOKING_ID', '$DRIVER_ID');
INSERT INTO public.ride_payments(
  booking_id, payer_id, driver_id, state, fare_minor, driver_minor, escrow_account, driver_account
) VALUES (
  '$BOOKING_ID', '$ADMIN_ID', '$DRIVER_ID', 'releasing', 10000, 8500, 'fac-escrow', 'fac-driver'
);
INSERT INTO public.ride_payment_transfers(
  booking_id, kind, amount_minor, source_account, destination_account, status
) VALUES (
  '$BOOKING_ID', 'driver', 8500, 'fac-escrow', 'fac-driver', 'ready'
);
SQL

# Race A: the Admin freeze obtains profile + wallet locks first. The payout
# claim runs on a separate PostgreSQL connection and must wait, then reject.
PGAPPNAME=matmove-freeze-first psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  >"$LOG_DIR/freeze-first.log" 2>&1 <<SQL &
BEGIN;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '$ADMIN_ID', true);
SELECT public.matmove_admin_set_wallet_frozen('$WALLET_ID', true, 'two-session freeze-first regression');
SELECT pg_sleep(2);
COMMIT;
SQL
freeze_pid=$!
wait_for_sleeping_session "matmove-freeze-first"

if PGAPPNAME=matmove-freeze-first-claim psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  --command "SELECT public.claim_ride_transfer('$BOOKING_ID', 'driver');" \
  >"$LOG_DIR/freeze-first-claim.log" 2>&1; then
  echo "Payout claim unexpectedly succeeded after the Admin freeze won the lock race." >&2
  cat "$LOG_DIR/freeze-first-claim.log" >&2
  exit 1
fi
wait "$freeze_pid"
grep -q "FORBIDDEN: Driver approval and an unfrozen profile are required" "$LOG_DIR/freeze-first-claim.log"
assert_value "ready:true" "SELECT status || ':' || (attempted_at IS NULL)::text FROM public.ride_payment_transfers WHERE booking_id = '$BOOKING_ID' AND kind = 'driver';"
assert_value "t" "SELECT p.is_wallet_frozen AND w.is_frozen FROM public.profiles p JOIN public.wallets w ON w.user_id = p.id WHERE p.id = '$DRIVER_ID';"
echo "PASS: freeze-first two-session race rejects the payout before attempt."

reset_rows

# Race B: the payout claim obtains profile + wallet locks first and marks the
# leg attempted. The separate Admin freeze connection must wait, then refuse
# the freeze until the uncertain/provider payout is reconciled.
PGAPPNAME=matmove-payout-first psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  >"$LOG_DIR/payout-first.log" 2>&1 <<SQL &
BEGIN;
SET ROLE service_role;
SELECT public.claim_ride_transfer('$BOOKING_ID', 'driver');
SELECT pg_sleep(2);
COMMIT;
SQL
payout_pid=$!
wait_for_sleeping_session "matmove-payout-first"

if PGAPPNAME=matmove-payout-first-freeze psql "$DATABASE_URL" --no-psqlrc --set ON_ERROR_STOP=1 \
  >"$LOG_DIR/payout-first-freeze.log" 2>&1 <<SQL
BEGIN;
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '$ADMIN_ID', true);
SELECT public.admin_set_wallet_active('$WALLET_ID', false, 'two-session payout-first regression');
COMMIT;
SQL
then
  echo "Admin freeze unexpectedly succeeded after the payout claim won the lock race." >&2
  exit 1
fi
wait "$payout_pid"
grep -q "PAYOUT_RECONCILIATION_REQUIRED" "$LOG_DIR/payout-first-freeze.log"
assert_value "pending:false" "SELECT status || ':' || (attempted_at IS NULL)::text FROM public.ride_payment_transfers WHERE booking_id = '$BOOKING_ID' AND kind = 'driver';"
assert_value "f" "SELECT p.is_wallet_frozen OR w.is_frozen FROM public.profiles p JOIN public.wallets w ON w.user_id = p.id WHERE p.id = '$DRIVER_ID';"
echo "PASS: payout-first two-session race keeps the wallet unfrozen pending reconciliation."
echo "PASS: both race outcomes verified using separate real PostgreSQL sessions."
