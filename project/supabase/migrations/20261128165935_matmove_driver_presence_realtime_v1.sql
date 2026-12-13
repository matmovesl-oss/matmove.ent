-- Allow only assigned Dispatch administrators to receive live Driver presence changes.
-- The existing Driver self-read policy remains unchanged.
drop policy if exists matmove_admin_dispatch_presence_read on public.matmove_driver_presence;
create policy matmove_admin_dispatch_presence_read
on public.matmove_driver_presence
for select
to authenticated
using (public.matmove_admin_any(array['dispatch']::text[]));

do $publication$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname='supabase_realtime'
      and schemaname='public'
      and tablename='matmove_driver_presence'
  ) then
    alter publication supabase_realtime add table public.matmove_driver_presence;
  end if;
end;
$publication$;
