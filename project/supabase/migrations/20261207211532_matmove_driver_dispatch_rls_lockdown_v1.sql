-- Apply only after the customer app is deployed and using matmove_driver_dispatch_requests().
-- This cutover removes direct access to open dispatch booking rows and driver mutations.
-- Remove permissive policies that made full booking rows readable to every
-- eligible online driver. Dispatch discovery is now exclusively via the RPC.
drop policy if exists matmove_dispatch_visibility on public.bookings;
drop policy if exists matmove_driver_radar_read on public.bookings;

drop policy if exists matmove_lock_bookings_select on public.bookings;
create policy matmove_lock_bookings_select
on public.bookings
for select
to authenticated
using (
  rider_id = (select auth.uid())
  or driver_id = (select auth.uid())
  or public.matmove_admin_any(array['dispatch', 'dashboard']::text[])
);

-- Drivers must use the authenticated ride-operation APIs for assignment,
-- cancellation, status and payment transitions. Do not let a driver update a
-- dispatch-visible or assigned booking row directly through PostgREST.
drop policy if exists matmove_lock_bookings_update on public.bookings;
create policy matmove_lock_bookings_update
on public.bookings
for update
to authenticated
using (
  rider_id = (select auth.uid())
  or public.matmove_admin_can('dispatch'::text)
)
with check (
  rider_id = (select auth.uid())
  or public.matmove_admin_can('dispatch'::text)
);
