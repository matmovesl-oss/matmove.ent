-- Allow the active MatMove owner to replace Android release objects via Storage upsert.
-- Keep the existing event-flyer update permission unchanged.
drop policy if exists matmove_authenticated_storage_update_allowlist on storage.objects;

create policy matmove_authenticated_storage_update_allowlist
on storage.objects
as restrictive
for update
to authenticated
using (
  (bucket_id = 'event-flyers' and matmove_admin_can('events.overview'))
  or
  (bucket_id = 'matmove-app-releases' and (select private.matmove_is_active_owner()))
)
with check (
  (bucket_id = 'event-flyers' and matmove_admin_can('events.overview'))
  or
  (bucket_id = 'matmove-app-releases' and (select private.matmove_is_active_owner()))
);
