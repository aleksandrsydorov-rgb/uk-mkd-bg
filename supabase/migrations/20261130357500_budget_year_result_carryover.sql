begin;

-- Year-end financial result → next calendar year (signed carryover).
-- remainder = plan + adjustments − (opening + operational) complex expenses (AdminBudget formula).
-- Savings (+) increase next-year effective budget; overspend (−) decreases it.

alter table public.budget_years
  add column if not exists closing_result_eur numeric(14, 2) null,
  add column if not exists carryover_applied_to_year_id uuid null
    references public.budget_years (id) on delete set null,
  add column if not exists carryover_from_prior_eur numeric(14, 2) not null default 0,
  add column if not exists carryover_from_year_id uuid null
    references public.budget_years (id) on delete set null;

comment on column public.budget_years.closing_result_eur is
  'Signed plan remainder at close (plan + adj − total expenses). Copied into next year.';
comment on column public.budget_years.carryover_applied_to_year_id is
  'Year that received this year''s closing_result_eur.';
comment on column public.budget_years.carryover_from_prior_eur is
  'Signed carryover from prior closed year; effective plan = sum(planned) + this.';
comment on column public.budget_years.carryover_from_year_id is
  'Prior year that supplied carryover_from_prior_eur.';

create unique index if not exists budget_years_carryover_from_year_uidx
  on public.budget_years (carryover_from_year_id)
  where carryover_from_year_id is not null;

-- ---------------------------------------------------------------------------
-- Compute signed year result (UI formula, complex-budget articles only)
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
    and (c.active is true or l.id is not null);

  return coalesce(v_result, 0);
end;
$fn$;

revoke all on function public.budget_year_closing_result_eur(uuid) from public, anon;
grant execute on function public.budget_year_closing_result_eur(uuid) to authenticated;

comment on function public.budget_year_closing_result_eur(uuid) is
  'Signed year plan remainder: plan + adjustments − opening − operational (complex budget).';

-- ---------------------------------------------------------------------------
-- Ensure next calendar year exists (draft + zero lines) for carryover target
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
  v_cat record;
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

  for v_cat in
    select c.id from public.budget_categories as c where c.active is true
  loop
    insert into public.budget_lines (year_id, category_id, planned_amount_eur)
    values (v_row.id, v_cat.id, 0)
    on conflict do nothing;
  end loop;

  return v_row;
end;
$fn$;

revoke all on function public.budget_ensure_next_year_for_carryover(integer, text) from public, anon;

-- ---------------------------------------------------------------------------
-- Close year: stamp result + apply signed carryover to Y+1
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_budget_year_status(
  p_year_id uuid,
  p_status text,
  p_decision_note text default null,
  p_decision_id uuid default null
)
returns public.budget_years
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
  v_row public.budget_years%rowtype;
  v_note text := nullif(btrim(coalesce(p_decision_note, '')), '');
  v_result numeric(14, 2);
  v_next public.budget_years%rowtype;
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
begin
  perform public.budget_assert_admin();
  if p_year_id is null then
    raise exception 'admin_set_budget_year_status: year required'
      using errcode = '22023';
  end if;
  if v_status is null or v_status not in ('draft', 'published', 'adopted', 'closed') then
    raise exception 'admin_set_budget_year_status: invalid status'
      using errcode = '22023';
  end if;

  select y.* into v_row
  from public.budget_years as y
  where y.id = p_year_id
  for update;
  if not found then
    raise exception 'admin_set_budget_year_status: not found'
      using errcode = 'P0002';
  end if;

  if v_status = 'draft' then
    if v_row.status not in ('draft', 'published') then
      raise exception 'admin_set_budget_year_status: reopen only from published'
        using errcode = 'P0001';
    end if;
    update public.budget_years as y
       set status = 'draft',
           published_at = null,
           updated_at = now()
     where y.id = p_year_id
    returning * into v_row;

  elsif v_status = 'published' then
    if v_row.status is distinct from 'draft' then
      raise exception 'admin_set_budget_year_status: publish only from draft'
        using errcode = 'P0001';
    end if;
    if not exists (select 1 from public.budget_lines as l where l.year_id = p_year_id) then
      raise exception 'admin_set_budget_year_status: no lines'
        using errcode = 'P0001';
    end if;
    update public.budget_years as y
       set status = 'published',
           published_at = now(),
           updated_at = now()
     where y.id = p_year_id
    returning * into v_row;

  elsif v_status = 'adopted' then
    if v_row.status not in ('published', 'adopted') then
      raise exception 'admin_set_budget_year_status: adopt from published'
        using errcode = 'P0001';
    end if;
    if p_decision_id is not null and not exists (
      select 1 from public.general_meeting_decisions as d where d.id = p_decision_id
    ) then
      raise exception 'admin_set_budget_year_status: decision not found'
        using errcode = 'P0002';
    end if;
    update public.budget_years as y
       set status = 'adopted',
           adopted_at = coalesce(y.adopted_at, now()),
           decision_note = coalesce(v_note, y.decision_note),
           decision_id = coalesce(p_decision_id, y.decision_id),
           updated_at = now()
     where y.id = p_year_id
    returning * into v_row;

  else -- closed
    -- Idempotent: already closed → do not re-apply carryover
    if v_row.status = 'closed' then
      return v_row;
    end if;
    if v_row.status is distinct from 'adopted' then
      raise exception 'admin_set_budget_year_status: close from adopted'
        using errcode = 'P0001';
    end if;

    v_result := public.budget_year_closing_result_eur(p_year_id);

    v_next := public.budget_ensure_next_year_for_carryover(
      v_row.calendar_year + 1,
      coalesce(v_email, v_row.created_by_email)
    );

    select y.* into v_next
    from public.budget_years as y
    where y.id = v_next.id
    for update;

    if v_next.status = 'closed' then
      raise exception 'admin_set_budget_year_status: next year already closed'
        using errcode = 'P0001';
    end if;
    if v_next.carryover_from_year_id is not null
       and v_next.carryover_from_year_id is distinct from p_year_id then
      raise exception 'admin_set_budget_year_status: next year already has carryover'
        using errcode = 'P0001';
    end if;

    update public.budget_years as y
       set carryover_from_prior_eur = v_result,
           carryover_from_year_id = p_year_id,
           updated_at = now()
     where y.id = v_next.id;

    update public.budget_years as y
       set status = 'closed',
           closed_at = now(),
           closing_result_eur = v_result,
           carryover_applied_to_year_id = v_next.id,
           updated_at = now()
     where y.id = p_year_id
    returning * into v_row;
  end if;

  return v_row;
end;
$fn$;

revoke all on function public.admin_set_budget_year_status(uuid, text, text, uuid) from public, anon;
grant execute on function public.admin_set_budget_year_status(uuid, text, text, uuid) to authenticated;

-- If Y is created after prior year was already closed, still pick up carryover.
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
  v_cat record;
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

  for v_cat in
    select c.id from public.budget_categories as c where c.active is true
  loop
    insert into public.budget_lines (year_id, category_id, planned_amount_eur)
    values (v_row.id, v_cat.id, 0)
    on conflict do nothing;
  end loop;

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

commit;
