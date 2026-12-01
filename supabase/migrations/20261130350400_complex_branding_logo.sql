-- Per-complex branding: display name from first-run installation + optional logo.
-- Logo lives in private storage bucket complex-branding; path stored on building_settings.
-- Authenticated clients read branding via RPC; only administration may replace the logo.
-- Default UI mark is chosen client-side when logo_path is null (same resolver).

alter table public.building_settings
  add column if not exists logo_storage_path text;

comment on column public.building_settings.logo_storage_path is
  'Private storage object path in bucket complex-branding (null = use default mark).';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'complex-branding',
  'complex-branding',
  false,
  2097152,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.get_complex_branding()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_name text;
  v_logo text;
begin
  if auth.uid() is null then
    raise exception 'get_complex_branding: not authenticated' using errcode = '28000';
  end if;

  select nullif(btrim(coalesce(i.display_name, i.complex_name, '')), '')
    into v_name
  from public.platform_installations as i
  order by i.created_at nulls last
  limit 1;

  select nullif(btrim(coalesce(bs.logo_storage_path, '')), '')
    into v_logo
  from public.building_settings as bs
  where bs.id = 1;

  return jsonb_build_object(
    'complex_name', coalesce(v_name, ''),
    'logo_path', v_logo,
    'has_custom_logo', v_logo is not null
  );
end;
$fn$;

revoke all on function public.get_complex_branding() from public, anon;
grant execute on function public.get_complex_branding() to authenticated;

comment on function public.get_complex_branding() is
  'Returns this complex display name + optional logo storage path for authenticated UI/PDF.';

create or replace function public.admin_set_complex_logo(p_path text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_path text := nullif(btrim(coalesce(p_path, '')), '');
  v_old text;
begin
  if not public.has_staff_role('администрация') then
    raise exception 'admin_set_complex_logo: not allowed' using errcode = '42501';
  end if;

  if v_path is not null then
    if v_path !~ '^logo/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp|gif)$' then
      raise exception 'admin_set_complex_logo: invalid path' using errcode = '22023';
    end if;
  end if;

  insert into public.building_settings (id)
  values (1)
  on conflict (id) do nothing;

  select nullif(btrim(coalesce(logo_storage_path, '')), '')
    into v_old
  from public.building_settings
  where id = 1;

  update public.building_settings
  set logo_storage_path = v_path,
      updated_at = now(),
      updated_by = coalesce(auth.email(), updated_by)
  where id = 1;

  return jsonb_build_object(
    'ok', true,
    'logo_path', v_path,
    'previous_path', v_old
  );
end;
$fn$;

revoke all on function public.admin_set_complex_logo(text) from public, anon;
grant execute on function public.admin_set_complex_logo(text) to authenticated;

-- Storage RLS: admin write under logo/; authenticated may read only the active path.
drop policy if exists complex_branding_select on storage.objects;
create policy complex_branding_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'complex-branding'
  and (
    public.has_staff_role('администрация')
    or exists (
      select 1
      from public.building_settings as bs
      where bs.id = 1
        and nullif(btrim(coalesce(bs.logo_storage_path, '')), '') = name
    )
  )
);

drop policy if exists complex_branding_insert on storage.objects;
create policy complex_branding_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'complex-branding'
  and public.has_staff_role('администрация')
  and name like 'logo/%'
);

drop policy if exists complex_branding_update on storage.objects;
create policy complex_branding_update
on storage.objects
for update
to authenticated
using (
  bucket_id = 'complex-branding'
  and public.has_staff_role('администрация')
)
with check (
  bucket_id = 'complex-branding'
  and public.has_staff_role('администрация')
  and name like 'logo/%'
);

drop policy if exists complex_branding_delete on storage.objects;
create policy complex_branding_delete
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'complex-branding'
  and public.has_staff_role('администрация')
);
