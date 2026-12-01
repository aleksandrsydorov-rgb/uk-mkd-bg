-- Optional single attachment (PDF or image) on announcements.
-- Upload to private bucket announcement-attachments; link columns on the row.
-- Orphan cleanup is the client's responsibility on failed publish (delete object).

alter table public.announcements
  add column if not exists attachment_path text,
  add column if not exists attachment_name text,
  add column if not exists attachment_mime text,
  add column if not exists attachment_size bigint;

comment on column public.announcements.attachment_path is
  'Private storage path in announcement-attachments; null = no file.';
comment on column public.announcements.attachment_name is
  'Original download filename shown to residents.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'announcement-attachments',
  'announcement-attachments',
  false,
  10485760,
  array[
    'application/pdf',
    'image/jpeg', 'image/png', 'image/webp', 'image/gif'
  ]
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.can_read_announcement_attachment(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select exists (
    select 1
    from public.announcements as a
    where a.attachment_path = p_name
      and p_name like 'announcements/' || a.id::text || '/%'
      and (
        public.has_staff_role('администрация')
        or public.is_owner()
        or (
          coalesce(a.guest_visible, false)
          and exists (
            select 1
            from public.property_guest_accesses as g
            where g.status = 'active'
              and lower(btrim(g.email)) = lower(btrim(coalesce(auth.email(), '')))
              and g.valid_from <= now()
              and (g.valid_until is null or g.valid_until >= now())
              and coalesce((g.permissions ->> 'announcements.guest_audience')::boolean, false)
          )
        )
      )
  );
$fn$;

revoke all on function public.can_read_announcement_attachment(text) from public, anon;
grant execute on function public.can_read_announcement_attachment(text) to authenticated;

create or replace function public.can_write_announcement_attachment(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if p_name is null or position('..' in p_name) > 0 then
    return false;
  end if;
  if p_name !~ '^announcements/(pending|[0-9]+)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,8}$' then
    return false;
  end if;
  return public.has_staff_role('администрация');
end;
$fn$;

revoke all on function public.can_write_announcement_attachment(text) from public, anon;
grant execute on function public.can_write_announcement_attachment(text) to authenticated;

drop policy if exists announcement_attachments_select on storage.objects;
create policy announcement_attachments_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'announcement-attachments'
  and public.can_read_announcement_attachment(name)
);

drop policy if exists announcement_attachments_insert on storage.objects;
create policy announcement_attachments_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'announcement-attachments'
  and public.can_write_announcement_attachment(name)
);

drop policy if exists announcement_attachments_update on storage.objects;
create policy announcement_attachments_update
on storage.objects
for update
to authenticated
using (
  bucket_id = 'announcement-attachments'
  and public.can_write_announcement_attachment(name)
)
with check (
  bucket_id = 'announcement-attachments'
  and public.can_write_announcement_attachment(name)
);

drop policy if exists announcement_attachments_delete on storage.objects;
create policy announcement_attachments_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'announcement-attachments'
  and public.can_write_announcement_attachment(name)
);

-- Client flow: insert row → upload to announcements/{id}/… → update attachment_* .
-- On failure delete the row and the storage object (no orphan / no broken link).
