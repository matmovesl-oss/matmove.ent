CREATE OR REPLACE FUNCTION public.matmove_admin_report_insights(p_actor uuid, p_period text DEFAULT 'daily'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare
  v_period text := coalesce(nullif(p_period, ''), 'daily');
  v_local_now timestamp := timezone('Africa/Freetown', now());
  v_today date := v_local_now::date;
  v_bucket_start date;
  v_bucket_end date;
  v_bucket_step interval;
  v_bucket_trunc text;
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_financials boolean;
  v_customers boolean;
  v_dispatch boolean;
  v_transactions boolean;
  v_gross_minor numeric := 0;
  v_fees_minor numeric := 0;
  v_driver_minor numeric := 0;
  v_merchant_sales_minor numeric := 0;
  v_activity_count bigint := 0;
  v_ride_count bigint := 0;
  v_merchant_count bigint := 0;
  v_active_customers bigint := 0;
  v_new_customers bigint := 0;
  v_bookings jsonb := null;
  v_registrations jsonb := null;
  v_activity jsonb := null;
  v_top_customers jsonb := null;
  v_top_drivers jsonb := null;
  v_top_merchants jsonb := null;
begin
  if v_period not in ('daily', 'weekly', 'monthly') then
    raise exception 'INVALID: Unsupported reporting period.';
  end if;

  if not exists (
    select 1
    from public.matmove_staff_access a
    where a.id = p_actor
      and a.is_active = true
      and a.removed_at is null
  ) then
    raise exception 'FORBIDDEN: Active Admin access required.';
  end if;

  v_financials := public.matmove_report_allowed(p_actor, 'financials');
  v_customers := public.matmove_report_allowed(p_actor, 'customers');
  v_dispatch := public.matmove_report_allowed(p_actor, 'dispatch');
  v_transactions := public.matmove_report_allowed(p_actor, 'transactions');

  if v_period = 'daily' then
    v_bucket_start := v_today - 29;
    v_bucket_end := v_today;
    v_bucket_step := interval '1 day';
    v_bucket_trunc := 'day';
  elsif v_period = 'weekly' then
    v_bucket_end := date_trunc('week', v_today::timestamp)::date;
    v_bucket_start := v_bucket_end - 77;
    v_bucket_step := interval '1 week';
    v_bucket_trunc := 'week';
  else
    v_bucket_end := date_trunc('month', v_today::timestamp)::date;
    v_bucket_start := (v_bucket_end - interval '11 months')::date;
    v_bucket_step := interval '1 month';
    v_bucket_trunc := 'month';
  end if;

  v_period_start := v_bucket_start::timestamp at time zone 'Africa/Freetown';
  v_period_end := (v_bucket_end::timestamp + v_bucket_step) at time zone 'Africa/Freetown';

  if v_financials then
    with activity as (
      select
        r.payer_id as customer_id,
        r.driver_id,
        null::uuid as merchant_id,
        r.fare_minor::numeric as gross_minor,
        r.fee_minor::numeric as fee_minor,
        r.driver_minor::numeric as driver_minor,
        0::numeric as merchant_sales_minor,
        'ride'::text as activity_type
      from public.ride_payments r
      where r.state = 'released'
        and r.created_at >= v_period_start
        and r.created_at < v_period_end

      union all

      select
        c.rider_id,
        c.driver_id,
        null::uuid,
        c.fare_minor::numeric,
        c.matmove_fee_minor::numeric,
        c.driver_cash_minor::numeric,
        0::numeric,
        'ride'::text
      from public.matmove_cash_ride_payments c
      where c.status = 'settled'
        and c.currency = 'SLE'
        and c.created_at >= v_period_start
        and c.created_at < v_period_end

      union all

      select
        m.rider_id,
        null::uuid,
        m.merchant_id,
        m.total_minor::numeric,
        m.fee_minor::numeric,
        0::numeric,
        m.product_minor::numeric,
        'merchant'::text
      from public.matmove_merchant_payments m
      where m.state = 'completed'
        and m.created_at >= v_period_start
        and m.created_at < v_period_end
    )
    select
      coalesce(sum(gross_minor), 0),
      coalesce(sum(fee_minor), 0),
      coalesce(sum(driver_minor), 0),
      coalesce(sum(merchant_sales_minor), 0),
      count(*)::bigint,
      count(*) filter (where activity_type = 'ride')::bigint,
      count(*) filter (where activity_type = 'merchant')::bigint,
      count(distinct customer_id)::bigint
    into
      v_gross_minor,
      v_fees_minor,
      v_driver_minor,
      v_merchant_sales_minor,
      v_activity_count,
      v_ride_count,
      v_merchant_count,
      v_active_customers
    from activity;

    v_activity := (
      with buckets as (
        select generate_series(v_bucket_start::timestamp, v_bucket_end::timestamp, v_bucket_step)::date as bucket_date
      ),
      activity as (
        select
          r.created_at,
          r.fare_minor::numeric as gross_minor,
          r.fee_minor::numeric as fee_minor,
          r.driver_minor::numeric as driver_minor,
          0::numeric as merchant_sales_minor
        from public.ride_payments r
        where r.state = 'released'
          and r.created_at >= v_period_start
          and r.created_at < v_period_end

        union all

        select
          c.created_at,
          c.fare_minor::numeric,
          c.matmove_fee_minor::numeric,
          c.driver_cash_minor::numeric,
          0::numeric
        from public.matmove_cash_ride_payments c
        where c.status = 'settled'
          and c.currency = 'SLE'
          and c.created_at >= v_period_start
          and c.created_at < v_period_end

        union all

        select
          m.created_at,
          m.total_minor::numeric,
          m.fee_minor::numeric,
          0::numeric,
          m.product_minor::numeric
        from public.matmove_merchant_payments m
        where m.state = 'completed'
          and m.created_at >= v_period_start
          and m.created_at < v_period_end
      ),
      totals as (
        select
          date_trunc(v_bucket_trunc, a.created_at at time zone 'Africa/Freetown')::date as bucket_date,
          sum(a.gross_minor)::numeric as gross_minor,
          sum(a.fee_minor)::numeric as fee_minor,
          sum(a.driver_minor)::numeric as driver_minor,
          sum(a.merchant_sales_minor)::numeric as merchant_sales_minor
        from activity a
        group by 1
      )
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'date', to_char(b.bucket_date, 'YYYY-MM-DD'),
            'grossMinor', coalesce(t.gross_minor, 0)::text,
            'platformFeeMinor', coalesce(t.fee_minor, 0)::text,
            'driverEarningsMinor', coalesce(t.driver_minor, 0)::text,
            'merchantSalesMinor', coalesce(t.merchant_sales_minor, 0)::text
          )
          order by b.bucket_date
        ),
        '[]'::jsonb
      )
      from buckets b
      left join totals t using (bucket_date)
    );

    if v_customers then
      v_top_customers := (
        with activity as (
          select r.payer_id as customer_id, r.fare_minor::numeric as gross_minor
          from public.ride_payments r
          where r.state = 'released' and r.created_at >= v_period_start and r.created_at < v_period_end
          union all
          select c.rider_id, c.fare_minor::numeric
          from public.matmove_cash_ride_payments c
          where c.status = 'settled' and c.currency = 'SLE'
            and c.created_at >= v_period_start and c.created_at < v_period_end
          union all
          select m.rider_id, m.total_minor::numeric
          from public.matmove_merchant_payments m
          where m.state = 'completed' and m.created_at >= v_period_start and m.created_at < v_period_end
        )
        select coalesce(jsonb_agg(to_jsonb(r) order by r.turnover_minor desc, r.name), '[]'::jsonb)
        from (
          select
            p.id,
            coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), 'Customer') as name,
            p.role,
            sum(a.gross_minor)::numeric(30,0)::text as turnover_minor,
            count(*)::text as transactions
          from activity a
          join public.profiles p on p.id = a.customer_id
          group by p.id, p.full_name, p.first_name, p.last_name, p.role
          order by sum(a.gross_minor) desc, name
          limit 10
        ) r
      );
    end if;

    if v_dispatch then
      v_top_drivers := (
        with earnings as (
          select r.driver_id, r.driver_minor::numeric as earned_minor
          from public.ride_payments r
          where r.state = 'released' and r.created_at >= v_period_start and r.created_at < v_period_end
          union all
          select c.driver_id, c.driver_cash_minor::numeric
          from public.matmove_cash_ride_payments c
          where c.status = 'settled' and c.currency = 'SLE'
            and c.created_at >= v_period_start and c.created_at < v_period_end
        )
        select coalesce(jsonb_agg(to_jsonb(r) order by r.earnings_minor desc, r.name), '[]'::jsonb)
        from (
          select
            p.id,
            coalesce(nullif(btrim(p.full_name), ''), nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), 'Driver') as name,
            sum(e.earned_minor)::numeric(30,0)::text as earnings_minor,
            count(*)::text as completed_trips
          from earnings e
          join public.profiles p on p.id = e.driver_id
          where e.earned_minor > 0
          group by p.id, p.full_name, p.first_name, p.last_name
          order by sum(e.earned_minor) desc, name
          limit 10
        ) r
      );
    end if;

    if v_transactions then
      v_top_merchants := (
        select coalesce(jsonb_agg(to_jsonb(r) order by r.sales_minor desc, r.name), '[]'::jsonb)
        from (
          select
            p.id,
            coalesce(nullif(btrim(p.business_name), ''), nullif(btrim(p.full_name), ''), nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''), 'Merchant') as name,
            sum(m.product_minor)::numeric(30,0)::text as sales_minor,
            count(*)::text as completed_orders
          from public.matmove_merchant_payments m
          join public.profiles p on p.id = m.merchant_id
          where m.state = 'completed'
            and m.created_at >= v_period_start
            and m.created_at < v_period_end
          group by p.id, p.business_name, p.full_name, p.first_name, p.last_name
          order by sum(m.product_minor) desc, name
          limit 10
        ) r
      );
    end if;
  end if;

  if v_customers then
    select count(*)::bigint
    into v_new_customers
    from public.profiles p
    where p.role in ('rider', 'driver', 'merchant')
      and p.created_at >= v_period_start
      and p.created_at < v_period_end;
  end if;

  if v_dispatch then
    v_bookings := (
      with buckets as (
        select generate_series(v_bucket_start::timestamp, v_bucket_end::timestamp, v_bucket_step)::date as bucket_date
      ),
      totals as (
        select
          date_trunc(v_bucket_trunc, b.created_at at time zone 'Africa/Freetown')::date as bucket_date,
          count(*)::bigint as total,
          count(*) filter (where b.status = 'completed')::bigint as completed,
          count(*) filter (where b.status = 'cancelled')::bigint as cancelled
        from public.bookings b
        where b.created_at >= v_period_start and b.created_at < v_period_end
        group by 1
      )
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'date', to_char(b.bucket_date, 'YYYY-MM-DD'),
            'total', coalesce(t.total, 0)::text,
            'completed', coalesce(t.completed, 0)::text,
            'cancelled', coalesce(t.cancelled, 0)::text
          )
          order by b.bucket_date
        ),
        '[]'::jsonb
      )
      from buckets b
      left join totals t using (bucket_date)
    );
  end if;

  if v_customers then
    v_registrations := (
      with buckets as (
        select generate_series(v_bucket_start::timestamp, v_bucket_end::timestamp, v_bucket_step)::date as bucket_date
      ),
      totals as (
        select
          date_trunc(v_bucket_trunc, p.created_at at time zone 'Africa/Freetown')::date as bucket_date,
          count(*)::bigint as total
        from public.profiles p
        where p.role in ('rider', 'driver', 'merchant')
          and p.created_at >= v_period_start and p.created_at < v_period_end
        group by 1
      )
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'date', to_char(b.bucket_date, 'YYYY-MM-DD'),
            'total', coalesce(t.total, 0)::text
          )
          order by b.bucket_date
        ),
        '[]'::jsonb
      )
      from buckets b
      left join totals t using (bucket_date)
    );
  end if;

  return jsonb_build_object(
    'actor', p_actor,
    'period', v_period,
    'generatedAt', now(),
    'windowStart', v_bucket_start::text,
    'windowEnd', (v_bucket_end + v_bucket_step - interval '1 day')::date::text,
    'metrics', jsonb_build_object(
      'grossTurnoverMinor', case when v_financials then v_gross_minor::numeric(30,0)::text else null end,
      'platformFeesMinor', case when v_financials then v_fees_minor::numeric(30,0)::text else null end,
      'driverEarningsMinor', case when v_financials then v_driver_minor::numeric(30,0)::text else null end,
      'merchantSalesMinor', case when v_financials and v_transactions then v_merchant_sales_minor::numeric(30,0)::text else null end,
      'activityCount', case when v_financials then v_activity_count::text else null end,
      'completedRides', case when v_dispatch and v_financials then v_ride_count::text else null end,
      'merchantOrders', case when v_financials and v_transactions then v_merchant_count::text else null end,
      'activeCustomers', case when v_financials and v_customers then v_active_customers::text else null end,
      'newCustomers', case when v_customers then v_new_customers::text else null end
    ),
    'trends', jsonb_build_object(
      'bookings', v_bookings,
      'registrations', v_registrations,
      'activity', v_activity
    ),
    'leaderboards', jsonb_build_object(
      'customers', v_top_customers,
      'drivers', v_top_drivers,
      'merchants', v_top_merchants
    )
  );
end;
$function$
