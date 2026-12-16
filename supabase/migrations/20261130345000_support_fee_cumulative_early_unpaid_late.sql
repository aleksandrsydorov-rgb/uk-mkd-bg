-- Support fee: cumulative early discount (sum of year payments) +
-- late increase from billing year_start on unpaid principal.
-- Additive / replace functions only — does not rewrite historical ledger rows.

begin;

-- ---------------------------------------------------------------------------
-- Schema: individual terms + unpaid principal snapshot (additive).
-- ---------------------------------------------------------------------------
alter table public.support_fee_assessments
  add column if not exists surcharge_mode text not null default 'policy',
  add column if not exists individual_discount_percent numeric(5, 2) not null default 0,
  add column if not exists individual_discount_ledger_id bigint null
    references public.support_fee_ledger (id),
  add column if not exists surcharge_unpaid_principal_snapshot numeric(12, 2) null,
  add column if not exists terms_updated_at timestamptz null,
  add column if not exists terms_updated_by_email text null,
  add column if not exists terms_reason text null;

alter table public.support_fee_assessments
  drop constraint if exists support_fee_assessments_surcharge_mode_chk;
alter table public.support_fee_assessments
  add constraint support_fee_assessments_surcharge_mode_chk
  check (surcharge_mode in ('policy', 'waive'));

alter table public.support_fee_assessments
  drop constraint if exists support_fee_assessments_individual_discount_chk;
alter table public.support_fee_assessments
  add constraint support_fee_assessments_individual_discount_chk
  check (individual_discount_percent in (0, 5, 10));

create table if not exists public.support_fee_assessment_terms_history (
  id bigserial primary key,
  assessment_id uuid not null references public.support_fee_assessments (id),
  property_id bigint not null,
  billing_year integer not null,
  changed_at timestamptz not null default now(),
  changed_by_email text not null,
  reason text not null,
  old_surcharge_mode text,
  new_surcharge_mode text,
  old_individual_discount_percent numeric(5, 2),
  new_individual_discount_percent numeric(5, 2),
  ledger_ids jsonb not null default '[]'::jsonb
);

create index if not exists support_fee_assessment_terms_history_assessment_idx
  on public.support_fee_assessment_terms_history (assessment_id, changed_at desc);

alter table public.support_fee_assessment_terms_history enable row level security;

revoke all on table public.support_fee_assessment_terms_history from public;
revoke all on table public.support_fee_assessment_terms_history from anon;
revoke all on table public.support_fee_assessment_terms_history from authenticated;

grant select on table public.support_fee_assessment_terms_history to authenticated;

drop policy if exists support_fee_assessment_terms_history_select
  on public.support_fee_assessment_terms_history;
create policy support_fee_assessment_terms_history_select
  on public.support_fee_assessment_terms_history
  for select to authenticated
  using (
    public.has_staff_role('администрация')
    or public.has_staff_role('бухгалтер')
  );

alter table public.support_fee_ledger
  drop constraint if exists support_fee_ledger_kind_chk;

alter table public.support_fee_ledger
  add constraint support_fee_ledger_kind_chk
  check (
    kind = any (
      array[
        'payment'::text,
        'charge'::text,
        'adjustment_debit'::text,
        'adjustment_credit'::text,
        'payment_reversal'::text,
        'assessment_void'::text,
        'assessment_restore'::text,
        'opening_obligation'::text,
        'opening_historical_settlement'::text,
        'opening_credit'::text,
        'late_increase_waive'::text,
        'early_discount'::text,
        'early_discount_reversal'::text,
        'late_penalty'::text,
        'late_penalty_reversal'::text,
        'individual_discount'::text,
        'individual_discount_reversal'::text,
        'terms_change'::text
      ]
    )
  );

-- Allow reverse + re-apply: drop period-unique indexes; active-row checks live in RPCs.
drop index if exists public.support_fee_ledger_early_discount_period_uidx;
drop index if exists public.support_fee_ledger_late_penalty_period_uidx;

alter table public.support_fee_assessments
  drop constraint if exists support_fee_assessments_pricing_rule_check;
alter table public.support_fee_assessments
  add constraint support_fee_assessments_pricing_rule_check
  check (pricing_rule = any (array[
    'early_full_payment'::text,
    'late'::text,
    'standard'::text,
    'individual_discount'::text
  ]));

alter table public.support_fee_assessments
  drop constraint if exists support_fee_assessments_pricing_reason_code_check;
alter table public.support_fee_assessments
  add constraint support_fee_assessments_pricing_reason_code_check
  check (
    pricing_reason_code is null
    or pricing_reason_code = any (array[
      'early_fully_covered_by_credit'::text,
      'early_fully_covered_by_payments'::text,
      'early_fully_covered_mixed'::text,
      'early_not_fully_covered'::text,
      'policy_disabled'::text,
      'is4_opening_state'::text,
      'policy_present_standard_finalize'::text,
      'unpaid_principal_at_year_start'::text,
      'early_discount_reversed'::text,
      'individual_discount_applied'::text,
      'surcharge_waived_by_terms'::text
    ])
  );

-- ---------------------------------------------------------------------------
-- Clock helper: production uses now(); verify scripts may set
-- uk.support_fee_test_as_of in-session (not an RPC argument).
-- ---------------------------------------------------------------------------
create or replace function public.support_fee_clock_now()
returns timestamptz
language plpgsql
stable
set search_path to ''
as $fn$
declare
  v_raw text := nullif(current_setting('uk.support_fee_test_as_of', true), '');
begin
  if v_raw is not null then
    begin
      return v_raw::timestamptz;
    exception
      when others then
        null;
    end;
  end if;
  return now();
end;
$fn$;

comment on function public.support_fee_clock_now() is
  'Support-fee authoritative clock. Optional session uk.support_fee_test_as_of for ROLLBACK tests only.';

revoke all on function public.support_fee_clock_now() from public, anon;
grant execute on function public.support_fee_clock_now() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Cumulative year-allocated payments toward early (replaces single-payment max).
-- ---------------------------------------------------------------------------
create or replace function public.support_fee_allocated_toward_early(
  p_assessment_id uuid,
  p_deadline timestamptz
)
returns numeric
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_sum numeric := 0;
begin
  select coalesce(round(sum(a.amount)::numeric, 2), 0)
    into v_sum
  from public.support_fee_allocations as a
  join public.support_fee_ledger as l on l.id = a.ledger_entry_id
  where a.assessment_id = p_assessment_id
    and a.allocation_type = 'payment'
    and l.kind = 'payment'
    and coalesce(l.effective_at, l.created_at) <= p_deadline
    and not exists (
      select 1
      from public.support_fee_ledger as r
      where r.kind = 'payment_reversal'
        and r.reverses_ledger_id = l.id
    );

  return round(coalesce(v_sum, 0), 2);
end;
$fn$;

comment on function public.support_fee_allocated_toward_early(uuid, timestamptz) is
  'Sum of year-allocated non-reversed payments with effective_at on/before early deadline. Partials combine.';

-- Net payments allocated to assessment (for unpaid principal).
create or replace function public.support_fee_net_payments_on_assessment(
  p_assessment_id uuid,
  p_as_of timestamptz default null
)
returns numeric
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_pay numeric := 0;
  v_rev numeric := 0;
  v_as_of timestamptz := coalesce(p_as_of, public.support_fee_clock_now());
begin
  select coalesce(round(sum(a.amount)::numeric, 2), 0)
    into v_pay
  from public.support_fee_allocations as a
  join public.support_fee_ledger as l on l.id = a.ledger_entry_id
  where a.assessment_id = p_assessment_id
    and a.allocation_type = 'payment'
    and l.kind = 'payment'
    and coalesce(l.effective_at, l.created_at) <= v_as_of
    and not exists (
      select 1 from public.support_fee_ledger as r
      where r.kind = 'payment_reversal' and r.reverses_ledger_id = l.id
    );

  select coalesce(round(sum(a.amount)::numeric, 2), 0)
    into v_rev
  from public.support_fee_allocations as a
  join public.support_fee_ledger as l on l.id = a.ledger_entry_id
  where a.assessment_id = p_assessment_id
    and a.allocation_type = 'payment_reversal'
    and coalesce(l.effective_at, l.created_at) <= v_as_of;

  return round(greatest(0, coalesce(v_pay, 0) - coalesce(v_rev, 0)), 2);
end;
$fn$;

revoke all on function public.support_fee_net_payments_on_assessment(uuid, timestamptz) from public, anon;
grant execute on function public.support_fee_net_payments_on_assessment(uuid, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Early discount: cumulative cover; reason code updated.
-- ---------------------------------------------------------------------------
create or replace function public.apply_support_fee_early_discount(
  p_assessment_id uuid,
  p_as_of timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_email text := auth.email();
  v_a public.support_fee_assessments;
  v_as_of timestamptz := coalesce(p_as_of, public.support_fee_clock_now());
  v_covered numeric;
  v_discount numeric;
  v_debt numeric;
  v_over numeric;
  v_new_debt numeric;
  v_new_over numeric;
  v_ledger_id bigint;
  v_remaining numeric;
  v_pct numeric;
  v_need numeric;
  v_year_start timestamptz;
begin
  if p_assessment_id is null then
    return jsonb_build_object('applied', false, 'reason', 'missing_assessment');
  end if;

  select * into v_a
  from public.support_fee_assessments as a
  where a.id = p_assessment_id
  for update;
  if not found then
    return jsonb_build_object('applied', false, 'reason', 'not_found');
  end if;

  if v_a.status in ('void', 'corrected') then
    return jsonb_build_object('applied', false, 'reason', 'inactive');
  end if;
  if public.support_fee_legacy_baked_early(v_a) then
    return jsonb_build_object('applied', false, 'reason', 'legacy_baked_early', 'idempotent', true);
  end if;
  if v_a.early_discount_ledger_id is not null
     or exists (
       select 1 from public.support_fee_ledger l
       where l.property_id = v_a.property_id
         and l.kind = 'early_discount'
         and l.period = v_a.billing_year::text
         and not exists (
           select 1 from public.support_fee_ledger r
           where r.kind = 'early_discount_reversal' and r.reverses_ledger_id = l.id
         )
     ) then
    return jsonb_build_object('applied', false, 'reason', 'already_discounted', 'idempotent', true);
  end if;
  -- Individual discount replaces standard early — do not also grant early.
  if coalesce(v_a.individual_discount_percent, 0) > 0 then
    return jsonb_build_object('applied', false, 'reason', 'individual_discount_active');
  end if;
  if v_a.late_penalty_ledger_id is not null
     or public.support_fee_legacy_baked_late(v_a)
     or exists (
       select 1 from public.support_fee_ledger l
       where l.property_id = v_a.property_id
         and l.kind = 'late_penalty'
         and l.period = v_a.billing_year::text
         and not exists (
           select 1 from public.support_fee_ledger r
           where r.kind in ('late_increase_waive', 'late_penalty_reversal')
             and r.reverses_ledger_id = l.id
         )
     ) then
    return jsonb_build_object('applied', false, 'reason', 'late_already_applied');
  end if;
  if v_a.early_deadline_at is null
     or coalesce(v_a.discount_percent, 0) <= 0
     or coalesce(v_a.early_amount, 0) <= 0 then
    return jsonb_build_object('applied', false, 'reason', 'no_early_policy');
  end if;

  v_year_start := public.support_fee_year_start(v_a.billing_year);
  -- After year start, standard early is no longer granted on new settlements.
  if v_as_of >= v_year_start then
    return jsonb_build_object('applied', false, 'reason', 'after_year_start');
  end if;
  if v_as_of > v_a.early_deadline_at then
    return jsonb_build_object('applied', false, 'reason', 'after_deadline');
  end if;

  v_need := round(coalesce(v_a.early_amount, 0), 2);
  v_covered := public.support_fee_allocated_toward_early(v_a.id, v_a.early_deadline_at);
  if v_covered + 0.001 < v_need then
    return jsonb_build_object(
      'applied', false,
      'reason', 'not_fully_covered',
      'covered', v_covered,
      'need', v_need
    );
  end if;

  v_discount := round(
    greatest(0, coalesce(v_a.base_amount, 0) - coalesce(v_a.early_amount, 0)),
    2
  );
  if v_discount <= 0 then
    return jsonb_build_object('applied', false, 'reason', 'zero_discount');
  end if;

  v_remaining := greatest(0, round(coalesce(v_a.remaining_due, 0), 2));
  perform set_config('uk.support_fee_allow_policy_ops', '1', true);

  select
    greatest(0, round(coalesce(p.debt, 0)::numeric, 2)),
    greatest(0, round(coalesce(p.overpayment, 0)::numeric, 2))
    into v_debt, v_over
  from public.properties as p
  where p.id = v_a.property_id
  for update;

  if v_discount <= v_remaining then
    if v_discount <= v_debt then
      v_new_debt := round(v_debt - v_discount, 2);
      v_new_over := v_over;
    else
      v_new_debt := 0;
      v_new_over := round(v_over + (v_discount - v_debt), 2);
    end if;
  else
    v_new_debt := v_debt;
    v_new_over := round(v_over + v_discount, 2);
  end if;

  v_pct := coalesce(v_a.discount_percent, 0);

  begin
    insert into public.support_fee_ledger (
      property_id, kind, amount, period, note, recorded_by,
      debt_after, overpayment_after, effective_at
    ) values (
      v_a.property_id,
      'early_discount',
      v_discount,
      v_a.billing_year::text,
      format('Скидка по годовой политике %s%% — %s €',
        trim(to_char(v_pct, 'FM999990.##')),
        trim(to_char(v_discount, 'FM999990.00'))),
      coalesce(nullif(btrim(v_email), ''), 'system'),
      v_new_debt,
      v_new_over,
      v_as_of
    )
    returning id into v_ledger_id;
  exception
    when unique_violation then
      return jsonb_build_object('applied', false, 'reason', 'already_discounted', 'idempotent', true);
  end;

  update public.support_fee_assessments
     set remaining_due = greatest(0, round(remaining_due - least(v_discount, remaining_due), 2)),
         final_amount = round(coalesce(early_amount, base_amount - v_discount), 2),
         status = case
           when remaining_due - least(v_discount, remaining_due) <= 0 then 'paid'
           else status
         end,
         pricing_rule = 'early_full_payment',
         pricing_reason_code = 'early_fully_covered_by_payments',
         qualification_status = 'qualified',
         qualification_checked_at = v_as_of,
         amount_covered_at_check = v_covered,
         dedicated_payment_at_check = v_covered,
         early_discount_ledger_id = v_ledger_id
   where id = v_a.id;

  update public.properties
     set debt = v_new_debt,
         overpayment = v_new_over
   where id = v_a.property_id;

  return jsonb_build_object(
    'applied', true,
    'assessment_id', v_a.id,
    'discount_ledger_id', v_ledger_id,
    'discount_amount', v_discount,
    'covered_sum', v_covered,
    'remaining_due', greatest(0, round(v_remaining - least(v_discount, v_remaining), 2))
  );
end;
$fn$;

-- ---------------------------------------------------------------------------
-- Late penalty: from year_start; % of unpaid principal; respect surcharge_mode.
-- ---------------------------------------------------------------------------
create or replace function public.apply_support_fee_late_penalty(
  p_assessment_id uuid,
  p_as_of timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_email text := auth.email();
  v_a public.support_fee_assessments;
  v_as_of timestamptz := coalesce(p_as_of, public.support_fee_clock_now());
  v_penalty numeric;
  v_debt numeric;
  v_over numeric;
  v_new_debt numeric;
  v_ledger_id bigint;
  v_pct numeric;
  v_early jsonb;
  v_covered numeric;
  v_year_start timestamptz;
  v_paid numeric;
  v_unpaid numeric;
  v_mode text;
begin
  if p_assessment_id is null then
    return jsonb_build_object('applied', false, 'reason', 'missing_assessment');
  end if;

  select * into v_a
  from public.support_fee_assessments as a
  where a.id = p_assessment_id
  for update;
  if not found then
    return jsonb_build_object('applied', false, 'reason', 'not_found');
  end if;

  if v_a.status in ('void', 'corrected') then
    return jsonb_build_object('applied', false, 'reason', 'inactive');
  end if;
  if public.support_fee_legacy_baked_late(v_a) then
    return jsonb_build_object('applied', false, 'reason', 'legacy_baked_late', 'idempotent', true);
  end if;

  v_mode := coalesce(nullif(btrim(v_a.surcharge_mode), ''), 'policy');
  if v_mode = 'waive' then
    return jsonb_build_object('applied', false, 'reason', 'surcharge_waived_by_terms', 'idempotent', true);
  end if;

  if v_a.late_penalty_ledger_id is not null
     or exists (
       select 1 from public.support_fee_ledger l
       where l.property_id = v_a.property_id
         and l.kind = 'late_penalty'
         and l.period = v_a.billing_year::text
         and not exists (
           select 1 from public.support_fee_ledger r
           where r.kind in ('late_increase_waive', 'late_penalty_reversal')
             and (r.reverses_ledger_id = l.id or (r.period = l.period and r.property_id = l.property_id))
         )
     ) then
    return jsonb_build_object('applied', false, 'reason', 'already_penalized', 'idempotent', true);
  end if;
  if v_a.early_discount_ledger_id is not null
     or public.support_fee_legacy_baked_early(v_a)
     or v_a.pricing_rule = 'early_full_payment' then
    return jsonb_build_object('applied', false, 'reason', 'early_applied');
  end if;
  if coalesce(v_a.increase_percent, 0) <= 0 then
    return jsonb_build_object('applied', false, 'reason', 'no_late_policy');
  end if;

  v_year_start := public.support_fee_year_start(v_a.billing_year);
  if v_as_of < v_year_start then
    return jsonb_build_object('applied', false, 'reason', 'before_year_start', 'year_start', v_year_start);
  end if;

  -- Last chance for early using deadline as as_of (payments dated in window).
  if v_a.early_deadline_at is not null then
    v_early := public.apply_support_fee_early_discount(v_a.id, v_a.early_deadline_at);
    if coalesce((v_early ->> 'applied')::boolean, false)
       or coalesce(v_early ->> 'reason', '') in ('already_discounted', 'legacy_baked_early') then
      return jsonb_build_object('applied', false, 'reason', 'early_resolved', 'early', v_early);
    end if;
  end if;

  select * into v_a
  from public.support_fee_assessments as a
  where a.id = p_assessment_id;

  if round(coalesce(v_a.remaining_due, 0), 2) <= 0 then
    return jsonb_build_object('applied', false, 'reason', 'settled_without_penalty');
  end if;

  v_paid := public.support_fee_net_payments_on_assessment(v_a.id, v_as_of);
  v_unpaid := round(greatest(0, coalesce(v_a.base_amount, 0) - coalesce(v_paid, 0)), 2);
  if v_unpaid <= 0 then
    return jsonb_build_object('applied', false, 'reason', 'principal_fully_paid');
  end if;

  v_pct := coalesce(v_a.increase_percent, 0);
  v_penalty := round(v_unpaid * v_pct / 100.0, 2);
  if v_penalty <= 0 then
    return jsonb_build_object('applied', false, 'reason', 'zero_penalty');
  end if;

  select
    greatest(0, round(coalesce(p.debt, 0)::numeric, 2)),
    greatest(0, round(coalesce(p.overpayment, 0)::numeric, 2))
    into v_debt, v_over
  from public.properties as p
  where p.id = v_a.property_id
  for update;

  v_new_debt := round(v_debt + v_penalty, 2);
  v_covered := public.support_fee_allocated_toward_early(
    v_a.id,
    coalesce(v_a.early_deadline_at, v_year_start - interval '1 second')
  );

  begin
    insert into public.support_fee_ledger (
      property_id, kind, amount, period, note, recorded_by,
      debt_after, overpayment_after, effective_at
    ) values (
      v_a.property_id,
      'late_penalty',
      v_penalty,
      v_a.billing_year::text,
      format('Надбавка %s%% от неоплаченной основной %s € — %s €',
        trim(to_char(v_pct, 'FM999990.##')),
        trim(to_char(v_unpaid, 'FM999990.00')),
        trim(to_char(v_penalty, 'FM999990.00'))),
      coalesce(nullif(btrim(v_email), ''), 'system'),
      v_new_debt,
      v_over,
      v_as_of
    )
    returning id into v_ledger_id;
  exception
    when unique_violation then
      return jsonb_build_object('applied', false, 'reason', 'already_penalized', 'idempotent', true);
  end;

  perform set_config('uk.support_fee_allow_policy_ops', '1', true);

  update public.support_fee_assessments
     set remaining_due = round(coalesce(remaining_due, 0) + v_penalty, 2),
         final_amount = round(coalesce(base_amount, 0) + v_penalty, 2),
         status = 'open',
         pricing_rule = 'late',
         pricing_reason_code = 'unpaid_principal_at_year_start',
         qualification_status = 'not_qualified',
         qualification_checked_at = v_as_of,
         amount_covered_at_check = v_covered,
         dedicated_payment_at_check = v_covered,
         late_penalty_ledger_id = v_ledger_id,
         surcharge_unpaid_principal_snapshot = v_unpaid
   where id = v_a.id;

  update public.properties
     set debt = v_new_debt
   where id = v_a.property_id;

  return jsonb_build_object(
    'applied', true,
    'assessment_id', v_a.id,
    'penalty_ledger_id', v_ledger_id,
    'penalty_amount', v_penalty,
    'unpaid_principal', v_unpaid,
    'remaining_due', round(coalesce(v_a.remaining_due, 0) + v_penalty, 2),
    'covered_sum', v_covered
  );
end;
$fn$;

-- Batch processor: still uses as_of; late gate is inside apply_*.
create or replace function public.process_support_fee_late_penalties(
  p_as_of timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_as_of timestamptz := coalesce(p_as_of, public.support_fee_clock_now());
  v_row record;
  v_res jsonb;
  v_applied int := 0;
  v_skipped int := 0;
  v_results jsonb := '[]'::jsonb;
begin
  if auth.role() is distinct from 'service_role'
     and session_user is distinct from 'postgres'
     and not public.can_manage_support_fees() then
    raise exception 'process_support_fee_late_penalties: not allowed';
  end if;

  for v_row in
    select a.id
    from public.support_fee_assessments as a
    where a.status = 'open'
      and coalesce(a.opening_import, false) is not true
      and a.late_penalty_ledger_id is null
      and a.early_discount_ledger_id is null
      and coalesce(a.increase_percent, 0) > 0
      and coalesce(nullif(btrim(a.surcharge_mode), ''), 'policy') = 'policy'
      and v_as_of >= public.support_fee_year_start(a.billing_year)
      and round(coalesce(a.remaining_due, 0), 2) > 0
    order by a.billing_year, a.created_at
  loop
    v_res := public.apply_support_fee_late_penalty(v_row.id, v_as_of);
    if coalesce((v_res ->> 'applied')::boolean, false) then
      v_applied := v_applied + 1;
    else
      v_skipped := v_skipped + 1;
    end if;
    v_results := v_results || jsonb_build_array(v_res);
  end loop;

  return jsonb_build_object(
    'as_of', v_as_of,
    'applied', v_applied,
    'skipped', v_skipped,
    'results', v_results
  );
end;
$fn$;

commit;
