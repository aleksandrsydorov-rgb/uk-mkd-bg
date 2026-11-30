-- Owner budget execution must match admin: apartment-linked (client) uk_expenses
-- are excluded from complex plan/fact totals.

create or replace function public.owner_get_budget_year(p_calendar_year integer default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_year integer := coalesce(
    p_calendar_year,
    extract(year from (now() at time zone 'Europe/Sofia'))::integer
  );
  v_row public.budget_years%rowtype;
  v_lines jsonb;
  v_exec jsonb;
begin
  if auth.uid() is null then
    raise exception 'owner_get_budget_year: not authenticated'
      using errcode = '28000';
  end if;
  perform public.budget_assert_module();

  if not exists (
    select 1 from public.properties as p where public.owns_property(p.id)
  ) then
    raise exception 'owner_get_budget_year: not allowed'
      using errcode = '42501';
  end if;

  select y.* into v_row
  from public.budget_years as y
  where y.calendar_year = v_year
    and y.status in ('published', 'adopted', 'closed')
  limit 1;

  if not found then
    return jsonb_build_object(
      'year', null,
      'calendar_year', v_year,
      'lines', '[]'::jsonb,
      'execution', '[]'::jsonb
    );
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'category_id', c.id,
    'category_code', c.code,
    'category_name_ru', c.name_ru,
    'category_name_en', c.name_en,
    'category_name_bg', c.name_bg,
    'planned_amount_eur', l.planned_amount_eur
  ) order by c.sort_order), '[]'::jsonb)
    into v_lines
  from public.budget_lines as l
  join public.budget_categories as c on c.id = l.category_id
  where l.year_id = v_row.id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'category_id', c.id,
    'category_code', c.code,
    'category_name_ru', c.name_ru,
    'category_name_en', c.name_en,
    'category_name_bg', c.name_bg,
    'planned_amount_eur', coalesce(l.planned_amount_eur, 0),
    'opening_amount_eur', coalesce((
      select sum(e.amount)::numeric
      from public.uk_expenses as e
      where e.budget_category_id = c.id
        and e.opening_import is true
        and e.status not in ('отменён', 'cancelled', 'rejected')
        and public.uk_expense_counts_in_complex_budget(e.property_id)
        and extract(year from e.expense_date::date)::integer = v_row.calendar_year
    ), 0),
    'operational_amount_eur', coalesce((
      select sum(e.amount)::numeric
      from public.uk_expenses as e
      where e.budget_category_id = c.id
        and public.budget_is_expense_published(e.status)
        and public.budget_expense_counts_in_operational_execution(e.opening_import)
        and public.uk_expense_counts_in_complex_budget(e.property_id)
        and extract(year from e.expense_date::date)::integer = v_row.calendar_year
    ), 0),
    'total_expenses_eur', coalesce((
      select sum(e.amount)::numeric
      from public.uk_expenses as e
      where e.budget_category_id = c.id
        and e.opening_import is true
        and e.status not in ('отменён', 'cancelled', 'rejected')
        and public.uk_expense_counts_in_complex_budget(e.property_id)
        and extract(year from e.expense_date::date)::integer = v_row.calendar_year
    ), 0) + coalesce((
      select sum(e.amount)::numeric
      from public.uk_expenses as e
      where e.budget_category_id = c.id
        and public.budget_is_expense_published(e.status)
        and public.budget_expense_counts_in_operational_execution(e.opening_import)
        and public.uk_expense_counts_in_complex_budget(e.property_id)
        and extract(year from e.expense_date::date)::integer = v_row.calendar_year
    ), 0),
    'plan_remainder_eur', coalesce(l.planned_amount_eur, 0) - (
      coalesce((
        select sum(e.amount)::numeric
        from public.uk_expenses as e
        where e.budget_category_id = c.id
          and e.opening_import is true
          and e.status not in ('отменён', 'cancelled', 'rejected')
          and public.uk_expense_counts_in_complex_budget(e.property_id)
          and extract(year from e.expense_date::date)::integer = v_row.calendar_year
      ), 0) + coalesce((
        select sum(e.amount)::numeric
        from public.uk_expenses as e
        where e.budget_category_id = c.id
          and public.budget_is_expense_published(e.status)
          and public.budget_expense_counts_in_operational_execution(e.opening_import)
          and public.uk_expense_counts_in_complex_budget(e.property_id)
          and extract(year from e.expense_date::date)::integer = v_row.calendar_year
      ), 0)
    ),
    'actual_amount_eur',
      coalesce((
        select sum(e.amount)::numeric
        from public.uk_expenses as e
        where e.budget_category_id = c.id
          and public.budget_is_expense_published(e.status)
          and public.budget_expense_counts_in_operational_execution(e.opening_import)
          and public.uk_expense_counts_in_complex_budget(e.property_id)
          and extract(year from e.expense_date::date)::integer = v_row.calendar_year
      ), 0)
      + coalesce((
        select sum(a.amount_eur)::numeric
        from public.budget_adjustments as a
        where a.year_id = v_row.id and a.category_id = c.id
      ), 0),
    'remaining_amount_eur',
      coalesce(l.planned_amount_eur, 0)
      - (
        coalesce((
          select sum(e.amount)::numeric
          from public.uk_expenses as e
          where e.budget_category_id = c.id
            and public.budget_is_expense_published(e.status)
            and public.budget_expense_counts_in_operational_execution(e.opening_import)
            and public.uk_expense_counts_in_complex_budget(e.property_id)
            and extract(year from e.expense_date::date)::integer = v_row.calendar_year
        ), 0)
        + coalesce((
          select sum(a.amount_eur)::numeric
          from public.budget_adjustments as a
          where a.year_id = v_row.id and a.category_id = c.id
        ), 0)
      )
  ) order by c.sort_order), '[]'::jsonb)
    into v_exec
  from public.budget_categories as c
  left join public.budget_lines as l
    on l.category_id = c.id and l.year_id = v_row.id
  where c.active is true or l.id is not null;

  return jsonb_build_object(
    'year', jsonb_build_object(
      'id', v_row.id,
      'calendar_year', v_row.calendar_year,
      'status', v_row.status,
      'title', v_row.title,
      'decision_note', v_row.decision_note,
      'published_at', v_row.published_at,
      'adopted_at', v_row.adopted_at,
      'closed_at', v_row.closed_at
    ),
    'calendar_year', v_row.calendar_year,
    'lines', v_lines,
    'execution', v_exec
  );
end;
$fn$;

revoke all on function public.owner_get_budget_year(integer) from public, anon;
grant execute on function public.owner_get_budget_year(integer) to authenticated;
