begin;
drop policy if exists matmove_homepage_post_assets_admin_insert on storage.objects;
create policy matmove_homepage_post_assets_admin_insert
on storage.objects for insert to authenticated
with check (
  bucket_id = 'matmove-homepage-posts'
  and (
    public.matmove_admin_can('notifications')
    or public.matmove_admin_can('events.overview')
  )
);
commit;