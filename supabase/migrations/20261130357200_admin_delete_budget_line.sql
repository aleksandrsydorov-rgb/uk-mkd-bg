-- Draft-only: remove a budget line (article) from a year plan.

begin;

create or replace function public.admin_delete_budget_line(
  p_year_id uuid,
  p_category_id uuid
)
returns void
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_status text;
  v_deleted int;
begin
  perform public.budget_assert_admin();
  if p_year_id is null or p_category_id is null then
    raise exception 'admin_delete_budget_line: year and category required'
      using errcode = '22023';
  end if;

  select y.status into v_status
  from public.budget_years as y
  where y.id = p_year_id;
  if v_status is null then
    raise exception 'admin_delete_budget_line: year not found'
      using errcode = 'P0002';
  end if;
  if v_status is distinct from 'draft' then
    raise exception 'admin_delete_budget_line: only draft editable'
      using errcode = 'P0001';
  end if;

  delete from public.budget_lines as l
  where l.year_id = p_year_id
    and l.category_id = p_category_id;
  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then
    raise exception 'admin_delete_budget_line: line not found'
      using errcode = 'P0002';
  end if;

  update public.budget_years set updated_at = now() where id = p_year_id;
end;
$fn$;

revoke all on function public.admin_delete_budget_line(uuid, uuid) from public, anon;
grant execute on function public.admin_delete_budget_line(uuid, uuid)
  to authenticated, service_role;

commit;
