-- Fix: complex_branding_select referenced building_settings.logo_storage_path as
-- the invoker. Authenticated only has column-limited SELECT on building_settings
-- (modes), so evaluating that policy throws "permission denied for table
-- building_settings" for ANY storage.objects access — including payment-receipt
-- uploads (upsert SELECT / INSERT with_check path).
-- Use a SECURITY DEFINER helper so logo path checks do not require table grants.

begin;

create or replace function public.is_active_complex_logo_path(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_logo text;
begin
  if p_name is null or nullif(btrim(p_name), '') is null then
    return false;
  end if;

  select nullif(btrim(coalesce(bs.logo_storage_path, '')), '')
    into v_logo
  from public.building_settings as bs
  where bs.id = 1;

  return v_logo is not null and v_logo = p_name;
end;
$fn$;

revoke all on function public.is_active_complex_logo_path(text) from public, anon;
grant execute on function public.is_active_complex_logo_path(text) to authenticated;

comment on function public.is_active_complex_logo_path(text) is
  'SECURITY DEFINER: true when p_name is the active complex-branding logo path.';

drop policy if exists complex_branding_select on storage.objects;
create policy complex_branding_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'complex-branding'
  and (
    public.has_staff_role('администрация')
    or public.is_active_complex_logo_path(name)
  )
);

commit;
