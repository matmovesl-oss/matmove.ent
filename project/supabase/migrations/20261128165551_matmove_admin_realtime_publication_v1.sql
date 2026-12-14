-- Add only RLS-protected operational tables to Supabase Realtime.
-- Row visibility remains controlled by the existing per-permission policies.
do $publication$
declare
  v_table text;
begin
  foreach v_table in array array[
    'bookings',
    'profiles',
    'kyc_submissions',
    'wallet_transactions',
    'payment_transactions'
  ] loop
    if to_regclass(format('public.%I', v_table)) is not null
       and not exists (
         select 1 from pg_publication_tables
         where pubname='supabase_realtime'
           and schemaname='public'
           and tablename=v_table
       ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$publication$;
