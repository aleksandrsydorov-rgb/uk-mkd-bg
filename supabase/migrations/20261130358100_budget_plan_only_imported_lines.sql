-- Budget plan/execution show only articles that exist as budget_lines for the year
-- (including planned_amount_eur = 0 from import/admin). Stop auto-seeding catalog
-- lines on year create / carryover. Remove only auto-seed zero lines on reserved
-- system catalog codes. Keep client_expense + complex_unassigned for UK expenses.
--
-- Auto-seed fingerprint (all must hold) — only then a line may be deleted:
--   1) category.code is in the closed product seed set below (not usr_* codes;
--      admin_create_budget_category_line always creates usr_*);
--   2) planned_amount_eur = 0 (admin_create_budget_year / ensure always inserted 0);
--   3) note is null/blank (auto-seed never sets note);
--   4) no budget_adjustments for that (year_id, category_id).
-- Non-zero lines, noted lines, adjusted lines, expenses, category rows, and
-- adjustment history are never deleted. Seed catalog rows stay active so
-- first-run/import can still resolve known codes by name.

begin;

-- ---------------------------------------------------------------------------
-- Built-in seed codes (product catalog; admin_create uses usr_* only)
-- ---------------------------------------------------------------------------
create temporary table _budget_seed_codes (
  code text primary key
) on commit drop;

insert into _budget_seed_codes (code) values
  ('maintenance'),
  ('cleaning'),
  ('security'),
  ('repairs'),
  ('utilities_common'),
  ('management'),
  ('other'),
  ('1.10'),
  ('svc_cctv'),
  ('svc_guard_post'),
  ('svc_hall_clean'),
  ('svc_reserve'),
  ('ops_reserve');

-- Guard: never touch non-zero seed lines (import/admin amounts on reserved codes).
-- If any exist, keep them; cleanup below excludes planned_amount_eur <> 0.

-- Delete only auto-seed shaped zero lines (no note, no adjustments).
-- Do not delete adjustments, expenses, or categories.
delete from public.budget_lines as l
using public.budget_categories as c
where l.category_id = c.id
  and c.code in (select s.code from _budget_seed_codes as s)
  and coalesce(l.planned_amount_eur, 0) = 0
  and nullif(btrim(coalesce(l.note, '')), '') is null
  and not exists (
    select 1
    from public.budget_adjustments as a
    where a.year_id = l.year_id
      and a.category_id = l.category_id
  );

-- Placeholder complex_unassigned was also auto-seeded into years with amount 0;
-- it must stay as a category for UK flow but must not appear as a plan article
-- unless an admin/import explicitly set a non-zero line or note/adjustment.
delete from public.budget_lines as l
using public.budget_categories as c
where l.category_id = c.id
  and c.code = 'complex_unassigned'
  and coalesce(l.planned_amount_eur, 0) = 0
  and nullif(btrim(coalesce(l.note, '')), '') is null
  and not exists (
    select 1
    from public.budget_adjustments as a
    where a.year_id = l.year_id
      and a.category_id = l.category_id
  );

-- Do not DELETE or deactivate seed category rows: first-run / import still resolve
-- catalog codes by name. Plan UI hides unused seeds via list RPCs + lines-only execution.

-- ---------------------------------------------------------------------------
-- Admin category picker: unused seed catalog codes stay out of "add line" lists
-- ---------------------------------------------------------------------------
create or replace function public.admin_list_budget_categories()
returns setof public.budget_categories
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  perform public.budget_assert_admin();
  return query
  select c.*
  from public.budget_categories as c
  where c.active is true
    and (
      c.code in ('client_expense', 'complex_unassigned')
      or c.code like 'usr_%'
      or exists (select 1 from public.budget_lines as l where l.category_id = c.id)
      or c.code not in (
        'maintenance','cleaning','security','repairs','utilities_common','management','other',
        '1.10','svc_cctv','svc_guard_post','svc_hall_clean','svc_reserve','ops_reserve'
      )
    )
  order by c.sort_order, c.code;
end;
$fn$;

revoke all on function public.admin_list_budget_categories() from public, anon;
grant execute on function public.admin_list_budget_categories() to authenticated;

-- ---------------------------------------------------------------------------
-- Execution: only categories that have a line in this year (0 plan stays visible)
-- ---------------------------------------------------------------------------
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
  from public.budget_lines as l
  join public.budget_categories as c on c.id = l.category_id
  left join lateral (
    select sum(e.amount)::numeric as amount
    from public.uk_expenses as e
    where e.budget_category_id = c.id
      and e.opening_import is true
      and e.status not in ('отменён', 'cancelled', 'rejected')
      and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
      and extract(year from e.expense_date::date)::integer = v_year
  ) as opn on true
  left join lateral (
    select sum(e.amount)::numeric as amount
    from public.uk_expenses as e
    where e.budget_category_id = c.id
      and public.budget_is_expense_published(e.status)
      and public.budget_expense_counts_in_operational_execution(e.opening_import)
      and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
      and extract(year from e.expense_date::date)::integer = v_year
  ) as op on true
  left join lateral (
    select sum(a.amount_eur)::numeric as amount
    from public.budget_adjustments as a
    where a.year_id = p_year_id and a.category_id = c.id
  ) as adj on true
  where l.year_id = p_year_id
    and c.counts_in_complex_budget is true
  order by c.sort_order, c.code;
end;
$fn$;

revoke all on function public.admin_budget_execution(uuid) from public, anon;
grant execute on function public.admin_budget_execution(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Year closing formula: same line set as execution
-- ---------------------------------------------------------------------------
create or replace function public.budget_year_closing_result_eur(p_year_id uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_year integer;
  v_result numeric(14, 2);
begin
  select y.calendar_year into v_year
  from public.budget_years as y
  where y.id = p_year_id;
  if v_year is null then
    raise exception 'budget_year_closing_result_eur: year not found'
      using errcode = 'P0002';
  end if;

  select coalesce(sum(
    coalesce(l.planned_amount_eur, 0)
    + coalesce(adj.amount, 0)
    - coalesce(opn.amount, 0)
    - coalesce(op.amount, 0)
  ), 0)::numeric(14, 2)
  into v_result
  from public.budget_lines as l
  join public.budget_categories as c on c.id = l.category_id
  left join lateral (
    select sum(e.amount)::numeric as amount
    from public.uk_expenses as e
    where e.budget_category_id = c.id
      and e.opening_import is true
      and e.status not in ('отменён', 'cancelled', 'rejected')
      and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
      and extract(year from e.expense_date::date)::integer = v_year
  ) as opn on true
  left join lateral (
    select sum(e.amount)::numeric as amount
    from public.uk_expenses as e
    where e.budget_category_id = c.id
      and public.budget_is_expense_published(e.status)
      and public.budget_expense_counts_in_operational_execution(e.opening_import)
      and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
      and extract(year from e.expense_date::date)::integer = v_year
  ) as op on true
  left join lateral (
    select sum(a.amount_eur)::numeric as amount
    from public.budget_adjustments as a
    where a.year_id = p_year_id and a.category_id = c.id
  ) as adj on true
  where l.year_id = p_year_id
    and c.counts_in_complex_budget is true;

  return coalesce(v_result, 0);
end;
$fn$;

revoke all on function public.budget_year_closing_result_eur(uuid) from public, anon;
grant execute on function public.budget_year_closing_result_eur(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- New year / carryover target: empty draft (no catalog zero-lines)
-- ---------------------------------------------------------------------------
create or replace function public.budget_ensure_next_year_for_carryover(
  p_calendar_year integer,
  p_created_by_email text
)
returns public.budget_years
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.budget_years%rowtype;
begin
  select y.* into v_row
  from public.budget_years as y
  where y.calendar_year = p_calendar_year
  for update;
  if found then
    return v_row;
  end if;

  insert into public.budget_years (
    calendar_year, status, title, created_by_email
  ) values (
    p_calendar_year, 'draft', null, nullif(btrim(coalesce(p_created_by_email, '')), '')
  )
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.budget_ensure_next_year_for_carryover(integer, text) from public, anon;

create or replace function public.admin_create_budget_year(
  p_calendar_year integer,
  p_title text default null
)
returns public.budget_years
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.budget_years%rowtype;
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_prior public.budget_years%rowtype;
begin
  perform public.budget_assert_admin();
  if p_calendar_year is null or p_calendar_year < 2020 or p_calendar_year > 2100 then
    raise exception 'admin_create_budget_year: invalid year'
      using errcode = '22023';
  end if;

  insert into public.budget_years (
    calendar_year, status, title, created_by_email
  ) values (
    p_calendar_year, 'draft', nullif(btrim(coalesce(p_title, '')), ''), v_email
  )
  returning * into v_row;

  -- Lines come only from first-run / budget file import or explicit admin create.

  select y.* into v_prior
  from public.budget_years as y
  where y.calendar_year = p_calendar_year - 1
    and y.status = 'closed'
    and y.closing_result_eur is not null
  for update;
  if found then
    if v_prior.carryover_applied_to_year_id is null
       or v_prior.carryover_applied_to_year_id = v_row.id then
      update public.budget_years as y
         set carryover_from_prior_eur = v_prior.closing_result_eur,
             carryover_from_year_id = v_prior.id,
             updated_at = now()
       where y.id = v_row.id
      returning * into v_row;

      update public.budget_years as y
         set carryover_applied_to_year_id = v_row.id,
             updated_at = now()
       where y.id = v_prior.id;
    end if;
  end if;

  return v_row;
end;
$fn$;

revoke all on function public.admin_create_budget_year(integer, text) from public, anon;
grant execute on function public.admin_create_budget_year(integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Owner execution: only plan lines for the year
-- ---------------------------------------------------------------------------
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
  where l.year_id = v_row.id
    and c.counts_in_complex_budget is true;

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
        and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
        and extract(year from e.expense_date::date)::integer = v_row.calendar_year
    ), 0),
    'operational_amount_eur', coalesce((
      select sum(e.amount)::numeric
      from public.uk_expenses as e
      where e.budget_category_id = c.id
        and public.budget_is_expense_published(e.status)
        and public.budget_expense_counts_in_operational_execution(e.opening_import)
        and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
        and extract(year from e.expense_date::date)::integer = v_row.calendar_year
    ), 0),
    'total_expenses_eur', coalesce((
      select sum(e.amount)::numeric
      from public.uk_expenses as e
      where e.budget_category_id = c.id
        and e.opening_import is true
        and e.status not in ('отменён', 'cancelled', 'rejected')
        and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
        and extract(year from e.expense_date::date)::integer = v_row.calendar_year
    ), 0) + coalesce((
      select sum(e.amount)::numeric
      from public.uk_expenses as e
      where e.budget_category_id = c.id
        and public.budget_is_expense_published(e.status)
        and public.budget_expense_counts_in_operational_execution(e.opening_import)
        and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
        and extract(year from e.expense_date::date)::integer = v_row.calendar_year
    ), 0),
    'plan_remainder_eur', coalesce(l.planned_amount_eur, 0) - (
      coalesce((
        select sum(e.amount)::numeric
        from public.uk_expenses as e
        where e.budget_category_id = c.id
          and e.opening_import is true
          and e.status not in ('отменён', 'cancelled', 'rejected')
          and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
          and extract(year from e.expense_date::date)::integer = v_row.calendar_year
      ), 0) + coalesce((
        select sum(e.amount)::numeric
        from public.uk_expenses as e
        where e.budget_category_id = c.id
          and public.budget_is_expense_published(e.status)
          and public.budget_expense_counts_in_operational_execution(e.opening_import)
          and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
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
          and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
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
            and public.uk_expense_counts_in_complex_budget(e.property_id, e.budget_category_id)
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
  from public.budget_lines as l
  join public.budget_categories as c on c.id = l.category_id
  where l.year_id = v_row.id
    and c.counts_in_complex_budget is true;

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

-- Expense picker: plan articles already used + UK placeholders (not seed catalog).
create or replace function public.list_budget_categories_for_expenses()
returns table (
  id uuid,
  code text,
  name_ru text,
  name_en text,
  name_bg text,
  counts_in_complex_budget boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if not (
    public.has_staff_role('администрация')
    or public.has_staff_role('бухгалтер')
  ) then
    raise exception 'list_budget_categories_for_expenses: not allowed'
      using errcode = '42501';
  end if;
  return query
  select
    c.id,
    c.code,
    c.name_ru,
    c.name_en,
    c.name_bg,
    c.counts_in_complex_budget
  from public.budget_categories as c
  where c.active is true
    and (
      c.code in ('client_expense', 'complex_unassigned')
      or exists (
        select 1 from public.budget_lines as l where l.category_id = c.id
      )
    )
  order by c.sort_order, c.code;
end;
$fn$;

revoke all on function public.list_budget_categories_for_expenses() from public, anon;
grant execute on function public.list_budget_categories_for_expenses() to authenticated;

commit;
