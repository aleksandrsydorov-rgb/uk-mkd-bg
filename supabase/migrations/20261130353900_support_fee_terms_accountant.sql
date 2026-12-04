-- Individual assessment terms (policy/admin): admin and accountant may apply.

begin;

create or replace function public.support_fee_is_admin_role()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select public.has_staff_role('администрация')
      or public.has_staff_role('бухгалтер');
$$;

comment on function public.support_fee_is_admin_role() is
  'Staff who may set support-fee individual assessment terms: administration or accountant.';

revoke all on function public.support_fee_is_admin_role() from public, anon;
grant execute on function public.support_fee_is_admin_role() to authenticated, service_role;

commit;
