-- Idempotent: ensure authenticated can SELECT public.staff (RLS staff_select still applies).
-- Production Amadeus 11 may already have this GRANT applied manually after the
-- 42501 login regression; other installs may lack it. Safe to re-run.

begin;

grant select on table public.staff to authenticated;

comment on table public.staff is
  'Staff directory. SELECT granted to authenticated; row visibility controlled by RLS policy staff_select.';

commit;
