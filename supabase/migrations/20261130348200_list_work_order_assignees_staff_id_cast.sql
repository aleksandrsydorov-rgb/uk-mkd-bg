-- Fix list_work_order_assignees 42883 when staff.id is bigint.
-- is_work_order_assignee_role(integer) exists; passing s.id (bigint) does not resolve.
-- Cast to integer to match assignee column / create_work_order args (ids fit int4).

begin;

create or replace function public.list_work_order_assignees()
returns table (
  id integer,
  name text,
  role text
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if auth.uid() is null then
    raise exception 'list_work_order_assignees: not authenticated' using errcode = '28000';
  end if;
  if not public.has_staff_role('администрация') then
    raise exception 'list_work_order_assignees: not allowed' using errcode = '42501';
  end if;

  return query
  select s.id::integer, s.name, s.role
  from public.staff as s
  where public.is_work_order_assignee_role(s.id::integer)
  order by s.name;
end;
$fn$;

revoke all on function public.list_work_order_assignees() from public;
revoke execute on function public.list_work_order_assignees() from anon;
grant execute on function public.list_work_order_assignees() to authenticated;

commit;
