-- Keep open dispatch discoverable without granting drivers row access to the full bookings table.
-- Drivers receive a deliberately limited JSON projection through this RPC.
create or replace function public.matmove_driver_dispatch_requests()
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
    raise exception 'AUTH: Sign in to view driver requests.';
  end if;

  v_role := public.matmove_preferences_role(v_uid);
  if v_role <> 'driver' then
    raise exception 'FORBIDDEN: Driver account required.';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', b.id,
      'driver_id', b.driver_id,
      'status', b.status,
      'service_type', b.service_type,
      'pickup_location', b.pickup_location,
      'destination_location', b.destination_location,
      'fare_amount', b.fare_amount,
      'created_at', b.created_at,
      'vehicle_type', b.vehicle_type,
      'scheduled_time', b.scheduled_time,
      -- The payment method is revealed only after the request is assigned
      -- to this driver; open dispatch cards do not expose payment choices.
      'payment_method', case when b.driver_id = v_uid then b.payment_method else null end,
      'fare_negotiation_allowed', b.payment_method is distinct from 'cash',
      'matmove_fare_version', b.matmove_fare_version
    ) order by b.created_at desc
  ), '[]'::jsonb)
  into v_result
  from public.bookings b
  where (
      b.driver_id = v_uid
      and b.status in ('pending', 'pending_admin', 'accepted', 'in_progress')
    )
    or (
      b.driver_id is null
      and b.status in ('pending', 'pending_admin')
      and b.rider_id is distinct from v_uid
      and not (coalesce(b.matmove_excluded_driver_ids, '{}'::uuid[]) @> array[v_uid]::uuid[])
      and exists (
        select 1
        from public.matmove_driver_presence presence
        where presence.driver_id = v_uid
          and presence.is_online is true
          and presence.last_seen_at > now() - interval '45 seconds'
      )
      and public.matmove_driver_radar_visible(b.rider_id, b.driver_id, b.status)
    );

  return v_result;
end;
$function$;

revoke all on function public.matmove_driver_dispatch_requests() from public, anon;
grant execute on function public.matmove_driver_dispatch_requests() to authenticated;
