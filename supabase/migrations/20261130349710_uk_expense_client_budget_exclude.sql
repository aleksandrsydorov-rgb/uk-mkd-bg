-- Apartment-linked uk_expenses (property_id set) are client-billable staff expenses;
-- they must not inflate complex (MC) budget execution totals.

begin;

create or replace function public.uk_expense_counts_in_complex_budget(p_property_id bigint)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_property_id is null;
$$;

comment on function public.uk_expense_counts_in_complex_budget(bigint) is
  'Budget execution uses only complex (MC) expenses; rows with property_id are client-billable.';

revoke all on function public.uk_expense_counts_in_complex_budget(bigint) from public, anon;
grant execute on function public.uk_expense_counts_in_complex_budget(bigint) to authenticated;

-- admin_budget_execution (latest shape from first_run_budget_opening)
create or replace function public.admin_budget_execution(p_year_id uuid)
returns table (
  category_id uuid,
  category_code text,
  category_name_ru text,
  planned_amount_eur numeric,
  expenses_amount_eur numeric,
  adjustments_amount_eur numeric,
  actual_amount_eur numeric,
  remaining_amount_eur numeric,
  opening_amount_eur numeric,
  operational_amount_eur numeric,
  total_expenses_eur numeric,
  plan_remainder_eur numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_year integer;
begin
  perform public.budget_assert_admin();
  select y.calendar_year into v_year
  from public.budget_years as y
  where y.id = p_year_id;
  if v_year is null then
    raise exception 'admin_budget_execution: year not found' using errcode = 'P0002';
  end if;

  return query
  select
    c.id,
    c.code,
    c.name_ru,
    coalesce(l.planned_amount_eur, 0)::numeric,
    coalesce(op.amount, 0)::numeric,
    coalesce(adj.amount, 0)::numeric,
    (coalesce(op.amount, 0) + coalesce(adj.amount, 0))::numeric,
    (coalesce(l.planned_amount_eur, 0) - (coalesce(op.amount, 0) + coalesce(adj.amount, 0)))::numeric,
    coalesce(opn.amount, 0)::numeric,
    coalesce(op.amount, 0)::numeric,
    (coalesce(opn.amount, 0) + coalesce(op.amount, 0))::numeric,
    (coalesce(l.planned_amount_eur, 0) - (coalesce(opn.amount, 0) + coalesce(op.amount, 0)))::numeric
  from public.budget_categories as c
  left join public.budget_lines as l
    on l.category_id = c.id and l.year_id = p_year_id
  left join lateral (
    select sum(e.amount)::numeric as amount
    from public.uk_expenses as e
    where e.budget_category_id = c.id
      and e.opening_import is true
      and e.status not in ('отменён', 'cancelled', 'rejected')
      and public.uk_expense_counts_in_complex_budget(e.property_id)
      and extract(year from e.expense_date::date)::integer = v_year
  ) as opn on true
  left join lateral (
    select sum(e.amount)::numeric as amount
    from public.uk_expenses as e
    where e.budget_category_id = c.id
      and public.budget_is_expense_published(e.status)
      and public.budget_expense_counts_in_operational_execution(e.opening_import)
      and public.uk_expense_counts_in_complex_budget(e.property_id)
      and extract(year from e.expense_date::date)::integer = v_year
  ) as op on true
  left join lateral (
    select sum(a.amount_eur)::numeric as amount
    from public.budget_adjustments as a
    where a.year_id = p_year_id and a.category_id = c.id
  ) as adj on true
  where c.active is true or l.id is not null
  order by c.sort_order, c.code;
end;
$fn$;

revoke all on function public.admin_budget_execution(uuid) from public, anon;
grant execute on function public.admin_budget_execution(uuid) to authenticated;

commit;