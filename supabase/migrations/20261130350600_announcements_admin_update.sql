-- Announcement create+attach and edit require UPDATE on public.announcements.
-- Baseline grants: SELECT + INSERT/DELETE for administration; UPDATE was missing,
-- so linking attachment_path after insert failed with 42501.

grant update on table public.announcements to authenticated;

drop policy if exists announcements_admin_update on public.announcements;
create policy announcements_admin_update
on public.announcements
for update
to authenticated
using (public.has_staff_role('администрация'))
with check (public.has_staff_role('администрация'));
