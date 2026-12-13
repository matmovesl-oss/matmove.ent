-- Add permission-scoped complete exports for merchant commerce and Travel manifests.
-- No RLS policies or data rows are changed. Only the existing read-only report registry is extended.
begin;

create or replace function public.matmove_report_definition(p_report text)
returns table(report text,title text,permission text,table_name text,key_name text,columns text[],row_filter text)
language sql immutable set search_path=pg_catalog,public as $definition$
 select * from (values
('customers','Customer accounts','customers','profiles','id',array['id','email','full_name','role','phone_number','kyc_status','created_at']::text[],'customer'),
('dispatch','Ride and delivery requests','dispatch','bookings','id',array['id','rider_id','driver_id','service_type','vehicle_type','pickup_location','destination_location','fare_amount','status','scheduled_time','created_at','updated_at']::text[],''),
('pricing','Vehicle pricing','pricing','pricing_settings','vehicle_type',array['vehicle_type','min_fare','per_km_rate']::text[],''),
('kyc','KYC submission history','kyc','kyc_submissions','id',array['id','profile_id','target_role','status','submitted_at','reviewed_at','created_at']::text[],''),
('wallets','Wallet records (cached balances)','financials','wallets','id',array['id','user_id','currency','balance','reserved_balance','is_frozen','monime_account_id','created_at']::text[],''),
('withdrawals','Withdrawal requests','payouts','withdrawal_requests','id',array['id','user_id','amount','currency','status','provider','provider_transaction_id','created_at','processed_at']::text[],''),
('payments','Application payment records','transactions','payment_transactions','id',array['id','user_id','wallet_id','type','amount','currency','status','provider_transaction_id','created_at']::text[],''),
('merchant_payments','Merchant checkouts','transactions','matmove_merchant_payments','id',array['id','rider_id','merchant_id','product_minor','delivery_minor','fee_minor','total_minor','state','delivery_state','created_at','updated_at']::text[],''),
('products','Merchant products','transactions','products','id',array['id','merchant_id','name','price','currency','description','is_available','created_at','catalog_updated_at','deleted_at']::text[],''),
('orders','Merchant orders','dispatch','app_orders','id',array['id','rider_id','merchant_id','product_name','price','status','created_at','delivery_location','delivery_time','quantity','wallet_payment_status','wallet_product_id']::text[],''),
('travel_bookings','Travel booking manifest','travel.manifest','travel_bookings','id',array['id','user_id','passenger_name','passenger_phone','passengers_count','fare_amount','departure_date','status','is_paid','boarded_at','created_at']::text[],''),

('staff','Staff assignments including removed staff','staff','matmove_staff_access','id',array['id','email','full_name','department','is_owner','is_active','invite_state','removed_at','created_at','updated_at']::text[],''),
('logs','Audit log history','logs','audit_logs','id',array['id','admin_id','target_user_id','action','created_at']::text[],''),
('staff_audit','Staff access audit history','logs','matmove_staff_audit','id',array['id','actor_id','target_id','action','created_at']::text[],''),
('spin_players','Wheel player rounds','games.players','matmove_spin_rounds','id',array['id','user_id','state','created_at','updated_at']::text[],''),
('arcade_players','Dice, fruit and number player rounds','games.players','matmove_arcade_rounds','id',array['id','user_id','game','state','created_at','updated_at']::text[],''),
('spin_overview','Wheel round states','games.overview','matmove_spin_rounds','id',array['id','user_id','state','created_at','updated_at']::text[],''),
('arcade_overview','Dice, fruit and number round states','games.overview','matmove_arcade_rounds','id',array['id','user_id','game','state','expires_at','created_at','updated_at']::text[],''),
('spin_entries','Wheel entry transfers','games.entries','matmove_spin_legs','id',array['id','round_id','amount_minor','provider_id','status','created_at','updated_at']::text[],'entry'),
('spin_winnings','Wheel prize transfers','games.winnings','matmove_spin_legs','id',array['id','round_id','spin_index','amount_minor','provider_id','status','created_at','updated_at']::text[],'win'),
('arcade_entries','Dice, fruit and number entry transfers','games.entries','matmove_arcade_legs','id',array['id','round_id','amount_minor','provider_id','status','created_at','updated_at']::text[],'entry'),
('arcade_winnings','Dice, fruit and number prize transfers','games.winnings','matmove_arcade_legs','id',array['id','round_id','attempt_index','amount_minor','provider_id','status','created_at','updated_at']::text[],'win'),
('game_settings','Published game configuration versions','games.settings','matmove_arcade_configs','id',array['id','created_by','created_at']::text[],''),
('game_recovery','Game recovery audit history','games.recovery','matmove_arcade_admin_events','id',array['id','admin_id','action','created_at']::text[],'')
 ) as definitions(report,title,permission,table_name,key_name,columns,row_filter)
 where report=p_report;
$definition$;

create or replace function public.matmove_admin_report_catalog(p_actor uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public as $catalog$
declare result jsonb;
begin
 if not exists(select 1 from public.matmove_staff_access where id=p_actor and is_active=true and removed_at is null)
 then raise exception 'FORBIDDEN: Active Admin access required.';end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',d.report,'title',d.title,'permission',d.permission,
  'columns',d.columns,'available',to_regclass(format('public.%I',d.table_name)) is not null,
  'note',case when d.report='wallets' then 'Database cached balances; not a live Monime balance.'
    when d.row_filter in ('entry','win') then 'Amounts are SLE minor units (100 = SLE 1). Only completed transfers are confirmed receipts.'
    else 'Operational database history. Missing optional fields are blank. Records reflect their state when read.' end)
  order by d.title),'[]'::jsonb) into result
 from unnest(array['customers','dispatch','pricing','kyc','wallets','withdrawals','payments','merchant_payments','products','orders','travel_bookings','staff','logs','staff_audit','spin_players','arcade_players','spin_overview','arcade_overview','spin_entries','spin_winnings','arcade_entries','arcade_winnings','game_settings','game_recovery']::text[]) k
 cross join lateral public.matmove_report_definition(k) d
 where public.matmove_report_allowed(p_actor,d.permission);
 return result;
end;
$catalog$;

commit;
