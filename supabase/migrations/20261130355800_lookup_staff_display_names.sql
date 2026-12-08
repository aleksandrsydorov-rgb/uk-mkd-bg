begin;

-- Display names for meter reading history «Источник» (staff card name by email).
-- Field staff may only SELECT their own staff row; this RPC returns name+email only.

create or replace function public.lookup_staff_display_names(p_emails text[])
returns table (
  email text,
  name text
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if public.current_staff_id() is null then
    raise exception 'lookup_staff_display_names: not allowed' using errcode = '42501';
  end if;

  return query
  select
    lower(btrim(s.email)) as email,
    s.name
  from public.staff as s
  where s.email is not null
    and btrim(s.email) <> ''
    and lower(btrim(s.email)) in (
      select lower(btrim(x))
      from unnest(coalesce(p_emails, '{}'::text[])) as x
      where btrim(coalesce(x, '')) <> ''
    );
end;
$fn$;

revoke all on function public.lookup_staff_display_names(text[]) from public, anon;
grant execute on function public.lookup_staff_display_names(text[]) to authenticated;

comment on function public.lookup_staff_display_names(text[]) is
  'Staff display names by email for reading history source column. Active staff only; no salary/roles.';

commit;
