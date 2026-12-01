-- Dedicated «client expense» article: trackable for UK, never in complex/MC budget plan/fact.

begin;

alter table public.budget_categories
  add column if not exists counts_in_complex_budget boolean not null default true;

comment on column public.budget_categories.counts_in_complex_budget is
  'When false, expenses under this article are off the complex (MC) budget — UK tracking only (e.g. client-billable work).';

insert into public.budget_categories (
  code,
  name_ru,
  name_en,
  name_bg,
  sort_order,
  active,
  group_code,
  group_name_ru,
  group_name_en,
  group_name_bg,
  counts_in_complex_budget
)
values (
  'client_expense',
  'Расходы клиента',
  'Client expenses',
  'Разходи на клиента',
  95,
  true,
  'off_budget',
  'Вне бюджета комплекса',
  'Outside complex budget',
  'Извън бюджета на комплекса',
  false
)
on conflict (code) do update
set name_ru = excluded.name_ru,
    name_en = excluded.name_en,
    name_bg = excluded.name_bg,
    sort_order = excluded.sort_order,
    active = true,
    group_code = excluded.group_code,
    group_name_ru = excluded.group_name_ru,
    group_name_en = excluded.group_name_en,
    group_name_bg = excluded.group_name_bg,
    counts_in_complex_budget = false;

-- property_id set OR off-budget category → not in complex budget.
drop function if exists public.uk_expense_counts_in_complex_budget(bigint);
create or replace function public.uk_expense_counts_in_complex_budget(
  p_property_id bigint,
  p_budget_category_id uuid default null
)
returns boolean
language sql
stable
set search_path = ''
as $$
  select
    p_property_id is null
    and coalesce(
      (
        select c.counts_in_complex_budget
        from public.budget_categories as c
        where c.id = p_budget_category_id
      ),
      true
    );
$$;

comment on function public.uk_expense_counts_in_complex_budget(bigint, uuid) is
  'Complex budget fact: only rows without apartment link and under a counts_in_complex_budget category.';

revoke all on function public.uk_expense_counts_in_complex_budget(bigint, uuid) from public, anon;
grant execute on function public.uk_expense_counts_in_complex_budget(bigint, uuid) to authenticated;

-- Admin budget execution: ignore off-budget articles entirely; keep property_id gate.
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
  where c.counts_in_complex_budget is true
    and (c.active is true or l.id is not null)
  order by c.sort_order, c.code;
end;
$fn$;

revoke all on function public.admin_budget_execution(uuid) from public, anon;
grant execute on function public.admin_budget_execution(uuid) to authenticated;

-- Owner budget: same exclusion for off-budget articles + apartment-linked rows.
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
  from public.budget_categories as c
  left join public.budget_lines as l
    on l.category_id = c.id and l.year_id = v_row.id
  where c.counts_in_complex_budget is true
    and (c.active is true or l.id is not null);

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

-- Field staff: client article requires an apartment and cannot be «common area».
create or replace function public.engineer_submit_expense(
  p_expense_date date,
  p_amount numeric,
  p_title text,
  p_budget_category_id uuid,
  p_photo_urls text[] default array[]::text[],
  p_description text default null,
  p_work_order_id uuid default null,
  p_property_id bigint default null,
  p_common_area boolean default false
)
returns public.uk_expenses
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_staff_id integer := public.current_staff_id();
  v_email text := lower(btrim(coalesce(auth.email(), '')));
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_wo public.work_orders;
  v_row public.uk_expenses;
  v_pending text := 'на проверке';
  v_common boolean := coalesce(p_common_area, false);
  v_property_id bigint := p_property_id;
  v_cat public.budget_categories%rowtype;
begin
  if auth.uid() is null or v_email = '' then
    raise exception 'engineer_submit_expense: not authenticated' using errcode = '28000';
  end if;
  if v_staff_id is null then
    raise exception 'engineer_submit_expense: not allowed' using errcode = '42501';
  end if;
  if not (
    public.is_field_expense_staff()
    or public.has_staff_role(v_role_admin)
  ) then
    raise exception 'engineer_submit_expense: not allowed' using errcode = '42501';
  end if;

  if p_expense_date is null then
    raise exception 'engineer_submit_expense: date required' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'engineer_submit_expense: amount required' using errcode = '22023';
  end if;
  if v_title is null then
    raise exception 'engineer_submit_expense: title required' using errcode = '22023';
  end if;
  if v_desc is not null and char_length(v_desc) > 4000 then
    raise exception 'engineer_submit_expense: description too long' using errcode = '22023';
  end if;
  if p_photo_urls is null or cardinality(p_photo_urls) < 1 then
    raise exception 'engineer_submit_expense: receipt required' using errcode = '23514';
  end if;

  select * into v_cat
  from public.budget_categories as bc
  where bc.id = p_budget_category_id and bc.active is true;
  if not found then
    raise exception 'engineer_submit_expense: invalid budget category' using errcode = '22023';
  end if;

  if p_work_order_id is not null then
    select * into v_wo from public.work_orders as w where w.id = p_work_order_id;
    if not found then
      raise exception 'engineer_submit_expense: work order not found' using errcode = 'P0002';
    end if;
    if v_wo.status in ('completed', 'cancelled') then
      raise exception 'engineer_submit_expense: work order closed' using errcode = '22023';
    end if;
    if v_wo.assigned_staff_id is distinct from v_staff_id
       and not public.has_staff_role(v_role_admin) then
      raise exception 'engineer_submit_expense: not assigned' using errcode = '42501';
    end if;
    if v_property_id is null then
      v_property_id := v_wo.target_property_id;
    end if;
  end if;

  -- Off-budget (client) article: always apartment-linked, never common-area complex cost.
  if v_cat.counts_in_complex_budget is false then
    v_common := false;
    if v_property_id is null then
      raise exception 'engineer_submit_expense: client expense requires apartment'
        using errcode = '22023';
    end if;
  end if;

  if v_property_id is not null then
    if not exists (select 1 from public.properties as p where p.id = v_property_id) then
      raise exception 'engineer_submit_expense: property not found' using errcode = 'P0002';
    end if;
  end if;

  insert into public.uk_expenses (
    expense_date,
    amount,
    title,
    description,
    status,
    created_by,
    photo_urls,
    budget_category_id,
    work_order_id,
    property_id,
    common_area
  )
  values (
    p_expense_date,
    round(p_amount::numeric, 2),
    v_title,
    v_desc,
    v_pending,
    v_email,
    p_photo_urls,
    p_budget_category_id,
    p_work_order_id,
    v_property_id,
    v_common
  )
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.engineer_submit_expense(
  date, numeric, text, uuid, text[], text, uuid, bigint, boolean
) from public, anon;
grant execute on function public.engineer_submit_expense(
  date, numeric, text, uuid, text[], text, uuid, bigint, boolean
) to authenticated;

create or replace function public.engineer_resubmit_expense(
  p_expense_id bigint,
  p_expense_date date,
  p_amount numeric,
  p_title text,
  p_budget_category_id uuid,
  p_photo_urls text[],
  p_description text default null,
  p_work_order_id uuid default null,
  p_property_id bigint default null,
  p_common_area boolean default false
)
returns public.uk_expenses
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_staff_id integer := public.current_staff_id();
  v_email text := lower(btrim(coalesce(auth.email(), '')));
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_row public.uk_expenses;
  v_returned text := 'на исправлении';
  v_pending text := 'на проверке';
  v_common boolean := coalesce(p_common_area, false);
  v_property_id bigint := p_property_id;
  v_cat public.budget_categories%rowtype;
begin
  if auth.uid() is null or v_email = '' then
    raise exception 'engineer_resubmit_expense: not authenticated' using errcode = '28000';
  end if;
  if v_staff_id is null then
    raise exception 'engineer_resubmit_expense: not allowed' using errcode = '42501';
  end if;
  if not (
    public.is_field_expense_staff()
    or public.has_staff_role(v_role_admin)
  ) then
    raise exception 'engineer_resubmit_expense: not allowed' using errcode = '42501';
  end if;

  select * into v_row from public.uk_expenses as e where e.id = p_expense_id;
  if not found then
    raise exception 'engineer_resubmit_expense: not found' using errcode = 'P0002';
  end if;
  if lower(btrim(coalesce(v_row.created_by, ''))) <> v_email
     and not public.has_staff_role(v_role_admin) then
    raise exception 'engineer_resubmit_expense: not owner' using errcode = '42501';
  end if;
  if v_row.status is distinct from v_returned then
    raise exception 'engineer_resubmit_expense: not returned' using errcode = '22023';
  end if;

  if p_expense_date is null then
    raise exception 'engineer_resubmit_expense: date required' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'engineer_resubmit_expense: amount required' using errcode = '22023';
  end if;
  if v_title is null then
    raise exception 'engineer_resubmit_expense: title required' using errcode = '22023';
  end if;
  if p_photo_urls is null or cardinality(p_photo_urls) < 1 then
    raise exception 'engineer_resubmit_expense: receipt required' using errcode = '23514';
  end if;

  select * into v_cat
  from public.budget_categories as bc
  where bc.id = p_budget_category_id and bc.active is true;
  if not found then
    raise exception 'engineer_resubmit_expense: invalid budget category' using errcode = '22023';
  end if;

  if v_cat.counts_in_complex_budget is false then
    v_common := false;
    if v_property_id is null then
      raise exception 'engineer_resubmit_expense: client expense requires apartment'
        using errcode = '22023';
    end if;
  end if;

  if v_property_id is not null
     and not exists (select 1 from public.properties as p where p.id = v_property_id) then
    raise exception 'engineer_resubmit_expense: property not found' using errcode = 'P0002';
  end if;

  update public.uk_expenses as e
  set
    expense_date = p_expense_date,
    amount = round(p_amount::numeric, 2),
    title = v_title,
    description = v_desc,
    status = v_pending,
    photo_urls = p_photo_urls,
    budget_category_id = p_budget_category_id,
    work_order_id = p_work_order_id,
    property_id = v_property_id,
    common_area = v_common,
    review_note = null,
    approved_at = null,
    approved_by = null
  where e.id = p_expense_id
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.engineer_resubmit_expense(
  bigint, date, numeric, text, uuid, text[], text, uuid, bigint, boolean
) from public, anon;
grant execute on function public.engineer_resubmit_expense(
  bigint, date, numeric, text, uuid, text[], text, uuid, bigint, boolean
) to authenticated;

drop function if exists public.list_budget_categories_for_expenses();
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
  order by c.sort_order, c.code;
end;
$fn$;

revoke all on function public.list_budget_categories_for_expenses() from public, anon;
grant execute on function public.list_budget_categories_for_expenses() to authenticated;

create or replace function public.admin_upsert_budget_line(
  p_year_id uuid,
  p_category_id uuid,
  p_planned_amount_eur numeric,
  p_note text default null
)
returns public.budget_lines
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_status text;
  v_row public.budget_lines%rowtype;
  v_amount numeric := coalesce(p_planned_amount_eur, 0);
  v_in_budget boolean;
begin
  perform public.budget_assert_admin();
  if p_year_id is null or p_category_id is null then
    raise exception 'admin_upsert_budget_line: year and category required'
      using errcode = '22023';
  end if;
  if v_amount < 0 then
    raise exception 'admin_upsert_budget_line: amount must be >= 0'
      using errcode = '22023';
  end if;

  select c.counts_in_complex_budget into v_in_budget
  from public.budget_categories as c
  where c.id = p_category_id and c.active is true;
  if v_in_budget is null then
    raise exception 'admin_upsert_budget_line: category not found'
      using errcode = 'P0002';
  end if;
  if v_in_budget is false then
    raise exception 'admin_upsert_budget_line: category outside complex budget'
      using errcode = '22023';
  end if;

  select y.status into v_status
  from public.budget_years as y
  where y.id = p_year_id;
  if v_status is null then
    raise exception 'admin_upsert_budget_line: year not found'
      using errcode = 'P0002';
  end if;
  if v_status is distinct from 'draft' then
    raise exception 'admin_upsert_budget_line: only draft editable'
      using errcode = 'P0001';
  end if;

  insert into public.budget_lines (
    year_id, category_id, planned_amount_eur, note, updated_at
  ) values (
    p_year_id, p_category_id, v_amount, nullif(btrim(coalesce(p_note, '')), ''), now()
  )
  on conflict (year_id, category_id) do update
    set planned_amount_eur = excluded.planned_amount_eur,
        note = excluded.note,
        updated_at = now()
  returning * into v_row;

  update public.budget_years set updated_at = now() where id = p_year_id;
  return v_row;
end;
$fn$;

revoke all on function public.admin_upsert_budget_line(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.admin_upsert_budget_line(uuid, uuid, numeric, text) to authenticated;

create or replace function public.admin_create_budget_adjustment(
  p_year_id uuid,
  p_category_id uuid,
  p_amount_eur numeric,
  p_reason text
)
returns public.budget_adjustments
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_status text;
  v_row public.budget_adjustments%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_in_budget boolean;
begin
  perform public.budget_assert_admin();
  if p_year_id is null or p_category_id is null then
    raise exception 'admin_create_budget_adjustment: year and category required'
      using errcode = '22023';
  end if;
  if p_amount_eur is null or p_amount_eur = 0 then
    raise exception 'admin_create_budget_adjustment: amount required'
      using errcode = '22023';
  end if;
  if v_reason is null then
    raise exception 'admin_create_budget_adjustment: reason required'
      using errcode = '22023';
  end if;

  select c.counts_in_complex_budget into v_in_budget
  from public.budget_categories as c
  where c.id = p_category_id and c.active is true;
  if v_in_budget is null then
    raise exception 'admin_create_budget_adjustment: category not found'
      using errcode = 'P0002';
  end if;
  if v_in_budget is false then
    raise exception 'admin_create_budget_adjustment: category outside complex budget'
      using errcode = '22023';
  end if;

  select y.status into v_status from public.budget_years as y where y.id = p_year_id;
  if v_status is null then
    raise exception 'admin_create_budget_adjustment: year not found'
      using errcode = 'P0002';
  end if;
  if v_status not in ('adopted', 'published') then
    raise exception 'admin_create_budget_adjustment: year not open for adjustments'
      using errcode = 'P0001';
  end if;

  insert into public.budget_adjustments (
    year_id, category_id, amount_eur, reason, created_by_email
  ) values (
    p_year_id, p_category_id, p_amount_eur, v_reason, v_email
  )
  returning * into v_row;
  return v_row;
end;
$fn$;

revoke all on function public.admin_create_budget_adjustment(uuid, uuid, numeric, text) from public, anon;
grant execute on function public.admin_create_budget_adjustment(uuid, uuid, numeric, text) to authenticated;

commit;
