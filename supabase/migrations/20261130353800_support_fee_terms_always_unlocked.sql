-- Individual terms (annual policy vs admin mode) are configurable immediately —
-- no longer gated until 01 Jan of the billing year.

begin;

create or replace function public.support_fee_individual_terms_unlocked(
  p_billing_year integer,
  p_as_of timestamptz default null
)
returns boolean
language sql
stable
set search_path to ''
as $$
  select true;
$$;

comment on function public.support_fee_individual_terms_unlocked(integer, timestamptz) is
  'Always true: admins may set policy/admin individual terms before billing year start.';

revoke all on function public.support_fee_individual_terms_unlocked(integer, timestamptz)
  from public, anon;
grant execute on function public.support_fee_individual_terms_unlocked(integer, timestamptz)
  to authenticated, service_role;

commit;
