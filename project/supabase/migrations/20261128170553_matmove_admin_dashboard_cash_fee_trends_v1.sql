create or replace function public.matmove_admin_dashboard_trends(p_actor uuid, p_period text default 'daily')
returns jsonb
language plpgsql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  local_now timestamp := timezone('Africa/Freetown', now());
  v_period text := coalesce(p_period, 'daily');
  v_trunc text;
  v_step interval;
  v_start date;
  v_end date;
  v_bookings jsonb := '[]'::jsonb;
  v_registrations jsonb := '[]'::jsonb;
  v_fees jsonb := null;
  v_fees_allowed boolean;
begin
  if v_period not in ('daily', 'weekly', 'monthly') then
    raise exception 'INVALID: Unsupported dashboard period.';
  end if;
  if not public.matmove_report_allowed(p_actor, 'dashboard') then
    raise exception 'FORBIDDEN: Active Dashboard permission required.';
  end if;

  if v_period = 'daily' then
    v_trunc := 'day'; v_step := interval '1 day'; v_end := local_now::date; v_start := v_end - 29;
  elsif v_period = 'weekly' then
    v_trunc := 'week'; v_step := interval '1 week'; v_end := date_trunc('week', local_now)::date; v_start := v_end - 77;
  else
    v_trunc := 'month'; v_step := interval '1 month'; v_end := date_trunc('month', local_now)::date; v_start := (v_end - interval '11 months')::date;
  end if;

  with buckets as (
    select generate_series(v_start::timestamp, v_end::timestamp, v_step)::date as bucket_date
  ), aggregates as (
    select date_trunc(v_trunc, b.created_at at time zone 'Africa/Freetown')::date as bucket_date,
      count(*)::bigint as total,
      count(*) filter (where b.status = 'completed')::bigint as completed,
      count(*) filter (where b.status = 'cancelled')::bigint as cancelled
    from public.bookings b
    where b.created_at >= (v_start::timestamp at time zone 'Africa/Freetown')
      and b.created_at < ((v_end::timestamp + v_step) at time zone 'Africa/Freetown')
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'date', to_char(b.bucket_date, 'YYYY-MM-DD'),
    'total', coalesce(a.total, 0)::text,
    'completed', coalesce(a.completed, 0)::text,
    'cancelled', coalesce(a.cancelled, 0)::text
  ) order by b.bucket_date), '[]'::jsonb)
  into v_bookings
  from buckets b left join aggregates a using (bucket_date);

  with buckets as (
    select generate_series(v_start::timestamp, v_end::timestamp, v_step)::date as bucket_date
  ), aggregates as (
    select date_trunc(v_trunc, p.created_at at time zone 'Africa/Freetown')::date as bucket_date,
      count(*)::bigint as total
    from public.profiles p
    where p.created_at >= (v_start::timestamp at time zone 'Africa/Freetown')
      and p.created_at < ((v_end::timestamp + v_step) at time zone 'Africa/Freetown')
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'date', to_char(b.bucket_date, 'YYYY-MM-DD'),
    'total', coalesce(a.total, 0)::text
  ) order by b.bucket_date), '[]'::jsonb)
  into v_registrations
  from buckets b left join aggregates a using (bucket_date);

  v_fees_allowed := public.matmove_report_allowed(p_actor, 'financials');
  if v_fees_allowed then
    with buckets as (
      select generate_series(v_start::timestamp, v_end::timestamp, v_step)::date as bucket_date
    ), fee_rows as (
      select date_trunc(v_trunc, r.created_at at time zone 'Africa/Freetown')::date as bucket_date,
        r.fee_minor::numeric as amount_minor
      from public.ride_payments r
      where r.state = 'released' and r.created_at >= (v_start::timestamp at time zone 'Africa/Freetown')
        and r.created_at < ((v_end::timestamp + v_step) at time zone 'Africa/Freetown')
      union all
      select date_trunc(v_trunc, c.created_at at time zone 'Africa/Freetown')::date,
        c.matmove_fee_minor::numeric
      from public.matmove_cash_ride_payments c
      where c.status = 'settled' and c.currency = 'SLE'
        and c.created_at >= (v_start::timestamp at time zone 'Africa/Freetown')
        and c.created_at < ((v_end::timestamp + v_step) at time zone 'Africa/Freetown')
      union all
      select date_trunc(v_trunc, m.created_at at time zone 'Africa/Freetown')::date,
        m.fee_minor::numeric
      from public.matmove_merchant_payments m
      where m.state = 'completed' and m.created_at >= (v_start::timestamp at time zone 'Africa/Freetown')
        and m.created_at < ((v_end::timestamp + v_step) at time zone 'Africa/Freetown')
    ), aggregates as (
      select bucket_date, sum(amount_minor)::numeric(30,0) as amount_minor
      from fee_rows group by bucket_date
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'date', to_char(b.bucket_date, 'YYYY-MM-DD'),
      'minor', coalesce(a.amount_minor, 0)::text,
      'currency', 'SLE'
    ) order by b.bucket_date), '[]'::jsonb)
    into v_fees
    from buckets b left join aggregates a using (bucket_date);
  end if;

  return jsonb_build_object(
    'actor', p_actor,
    'period', v_period,
    'generatedAt', now(),
    'bookings', v_bookings,
    'registrations', v_registrations,
    'platformFees', v_fees
  );
end;
$function$;

revoke all on function public.matmove_admin_dashboard_trends(uuid, text) from public, anon, authenticated;
grant execute on function public.matmove_admin_dashboard_trends(uuid, text) to service_role;
