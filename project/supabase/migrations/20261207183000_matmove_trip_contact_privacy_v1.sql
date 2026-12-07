-- Restrict trip contact cards to the actual trip participants.
-- Open dispatch requests expose only operational trip metadata; no rider name,
-- phone number, payment settlement details, or investigation data before acceptance.

create or replace function public.matmove_trip_contact_cards_safe(p_booking_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception 'AUTH: Sign in to view trip details.';
  end if;

  if p_booking_ids is null or cardinality(p_booking_ids) = 0 then
    return '[]'::jsonb;
  end if;

  if cardinality(p_booking_ids) > 100 then
    raise exception 'INVALID: Request no more than 100 trip cards at once.';
  end if;

  v_role := public.matmove_preferences_role(v_uid);
  if v_role not in ('rider', 'merchant', 'driver') then
    raise exception 'FORBIDDEN: Customer or Driver account required.';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'bookingId', b.id,
      'status', b.status,
      'rider',
        case
          when v_role in ('rider', 'merchant') or b.driver_id = v_uid
          then case when rp.id is null then null else jsonb_build_object(
            'id', rp.id,
            'full_name', coalesce(
              nullif(btrim(rp.full_name), ''),
              nullif(btrim(concat_ws(' ', nullif(btrim(rp.first_name), ''), nullif(btrim(rp.last_name), ''))), ''),
              nullif(btrim(rp.business_name), ''),
              'MatMove customer'
            ),
            'phone', coalesce(nullif(btrim(rp.phone), ''), nullif(btrim(rp.phone_number), ''), '')
          ) end
          else null
        end,
      'driver',
        case
          when v_role in ('rider', 'merchant') or b.driver_id = v_uid
          then case when dp.id is null then null else jsonb_build_object(
            'id', dp.id,
            'full_name', coalesce(
              nullif(btrim(dp.full_name), ''),
              nullif(btrim(concat_ws(' ', nullif(btrim(dp.first_name), ''), nullif(btrim(dp.last_name), ''))), ''),
              'MatMove driver'
            ),
            'phone', coalesce(nullif(btrim(dp.phone), ''), nullif(btrim(dp.phone_number), ''), ''),
            'vehicle_type', nullif(btrim(dp.vehicle_type), '')
          ) end
          else null
        end,
      'payment',
        case
          when v_role = 'driver' and b.driver_id is distinct from v_uid then null
          else jsonb_build_object(
            'method', case when b.payment_method = 'cash' then 'cash' else 'digital' end,
            'status', case
              when b.payment_method = 'cash' then (
                select cp.status from public.matmove_cash_ride_payments cp
                where cp.booking_id = b.id limit 1
              )
              else (
                select rpmt.state from public.ride_payments rpmt
                where rpmt.booking_id = b.id limit 1
              )
            end
          )
        end
    ) order by b.created_at desc
  ), '[]'::jsonb)
  into v_result
  from public.bookings b
  left join public.profiles rp on rp.id = b.rider_id
  left join public.profiles dp on dp.id = b.driver_id
  where b.id = any(p_booking_ids)
    and (
      (v_role in ('rider', 'merchant') and b.rider_id = v_uid)
      or
      (v_role = 'driver' and (
        b.driver_id = v_uid
        or (
          b.driver_id is null
          and b.status in ('pending', 'pending_admin')
          and public.matmove_driver_radar_visible(b.rider_id, b.driver_id, b.status)
        )
      ))
    );

  return v_result;
end;
$function$;

-- Preserve the legacy RPC name for already-open customer app sessions, but
-- route it through the same participant-scoped implementation. This allows a
-- staged app rollout without leaving the old disclosure behavior available.
create or replace function public.matmove_trip_contact_cards(p_booking_ids uuid[])
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select public.matmove_trip_contact_cards_safe(p_booking_ids);
$function$;

revoke all on function public.matmove_trip_contact_cards(uuid[]) from public, anon;
grant execute on function public.matmove_trip_contact_cards(uuid[]) to authenticated;

revoke all on function public.matmove_trip_contact_cards_safe(uuid[]) from public, anon;
grant execute on function public.matmove_trip_contact_cards_safe(uuid[]) to authenticated;
