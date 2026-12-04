-- Support fee: quantity_basis on tariff version — gross apartment area vs ideal-parts area
-- (area_sqm − living_area_sqm, same as property-book card). Capital repair unchanged.

begin;

-- ---------------------------------------------------------------------------
-- 1. Schema
-- ---------------------------------------------------------------------------

alter table public.tariff_versions
  add column if not exists quantity_basis text;

comment on column public.tariff_versions.quantity_basis is
  'support_fee only: gross_area | ideal_parts_area. Null/ignored for other tariffs.';

alter table public.tariff_versions
  drop constraint if exists tariff_versions_quantity_basis_check;

alter table public.tariff_versions
  add constraint tariff_versions_quantity_basis_check
  check (
    quantity_basis is null
    or quantity_basis in ('gross_area', 'ideal_parts_area')
  );

-- Cancelled tariff_versions rows are immutable; backfill only mutable published rows.
update public.tariff_versions as tv
set quantity_basis = 'gross_area'
from public.tariff_catalog as c
where c.id = tv.tariff_id
  and c.tariff_key = 'support_fee'
  and tv.quantity_basis is null
  and tv.status = 'published'
  and tv.cancelled_at is null;

alter table public.support_fee_assessments
  add column if not exists quantity_basis_snapshot text;

alter table public.support_fee_assessments
  add column if not exists living_area_sqm_snapshot numeric(12, 3);

comment on column public.support_fee_assessments.quantity_basis_snapshot is
  'gross_area | ideal_parts_area frozen at finalize; area_sqm_snapshot holds the billed м².';

comment on column public.support_fee_assessments.living_area_sqm_snapshot is
  'Living area frozen when quantity_basis was ideal_parts_area; null for gross_area.';

alter table public.support_fee_assessments
  drop constraint if exists support_fee_assessments_quantity_basis_snapshot_check;

alter table public.support_fee_assessments
  add constraint support_fee_assessments_quantity_basis_snapshot_check
  check (
    quantity_basis_snapshot is null
    or quantity_basis_snapshot in ('gross_area', 'ideal_parts_area')
  );

-- ---------------------------------------------------------------------------
-- 2. Helpers
-- ---------------------------------------------------------------------------

create or replace function public.support_fee_normalize_quantity_basis(p_basis text)
returns text
language sql
immutable
set search_path = ''
as $fn$
  select case
    when lower(btrim(coalesce(p_basis, ''))) = 'ideal_parts_area' then 'ideal_parts_area'
    else 'gross_area'
  end;
$fn$;

revoke all on function public.support_fee_normalize_quantity_basis(text) from public, anon;
grant execute on function public.support_fee_normalize_quantity_basis(text) to authenticated;

comment on function public.support_fee_normalize_quantity_basis(text) is
  'Maps free text to gross_area | ideal_parts_area (default gross_area).';

create or replace function public.support_fee_quantity_sqm(
  p_property_id bigint,
  p_quantity_basis text,
  p_strict boolean default true
)
returns table (
  quantity_sqm numeric,
  area_sqm numeric,
  living_area_sqm numeric,
  quantity_basis text
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_basis text := public.support_fee_normalize_quantity_basis(p_quantity_basis);
  v_area numeric;
  v_living numeric;
  v_qty numeric;
begin
  select coalesce(p.area_sqm, 0)::numeric, p.living_area_sqm::numeric
    into v_area, v_living
  from public.properties as p
  where p.id = p_property_id;

  if not found then
    if p_strict then
      raise exception 'support_fee_quantity_sqm: property not found' using errcode = 'P0002';
    end if;
    return query select 0::numeric, 0::numeric, null::numeric, v_basis;
    return;
  end if;

  if v_basis = 'ideal_parts_area' then
    if v_living is null then
      if p_strict then
        raise exception
          'support_fee_quantity_sqm: living_area_sqm required for ideal_parts_area'
          using errcode = '22023';
      end if;
      return query select 0::numeric, round(v_area, 3), null::numeric, v_basis;
      return;
    end if;
    if v_living < 0 or v_area < 0 or v_living > v_area + 0.000000001 then
      if p_strict then
        raise exception
          'support_fee_quantity_sqm: invalid living_area_sqm for ideal_parts_area'
          using errcode = '22023';
      end if;
      return query select 0::numeric, round(v_area, 3), round(v_living, 3), v_basis;
      return;
    end if;
    v_qty := round(v_area - v_living, 2);
    return query select v_qty, round(v_area, 3), round(v_living, 3), v_basis;
    return;
  end if;

  v_qty := round(coalesce(v_area, 0), 3);
  return query select v_qty, v_qty, null::numeric, v_basis;
end;
$fn$;

revoke all on function public.support_fee_quantity_sqm(bigint, text, boolean) from public, anon;
grant execute on function public.support_fee_quantity_sqm(bigint, text, boolean) to authenticated;

comment on function public.support_fee_quantity_sqm(bigint, text, boolean) is
  'Billed м² for support fee: gross area_sqm or (area − living) for ideal_parts_area.';

-- ---------------------------------------------------------------------------
-- 3. Charge helpers
-- ---------------------------------------------------------------------------

create or replace function public.support_fee_base_amount_for_year(
  p_property_id bigint,
  p_billing_year integer
)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_qty numeric;
  v_rate numeric;
  v_kind text;
  v_version_id uuid;
  v_basis text;
begin
  if not (
    public.owns_property(p_property_id)
    or public.has_staff_role('администрация')
    or public.has_staff_role('бухгалтер')
  ) then
    raise exception 'support_fee_base_amount_for_year: not allowed'
      using errcode = '42501';
  end if;

  if p_property_id is null then
    raise exception 'support_fee_base_amount_for_year: property required'
      using errcode = '22023';
  end if;

  v_kind := public.property_tariff_subject_kind(p_property_id);

  select r.tariff_version_id, r.rate
    into v_version_id, v_rate
  from public.resolve_support_tariff_for_year(p_billing_year, v_kind) as r;

  if v_version_id is null or v_rate is null then
    return 0;
  end if;

  select coalesce(tv.quantity_basis, 'gross_area')
    into v_basis
  from public.tariff_versions as tv
  where tv.id = v_version_id;

  select q.quantity_sqm
    into v_qty
  from public.support_fee_quantity_sqm(p_property_id, coalesce(v_basis, 'gross_area'), false) as q;

  return round(coalesce(v_qty, 0) * v_rate, 2);
end;
$fn$;

revoke all on function public.support_fee_base_amount_for_year(bigint, integer) from public, anon;
grant execute on function public.support_fee_base_amount_for_year(bigint, integer) to authenticated;

create or replace function public.finalize_support_fee_assessment(p_property_id bigint, p_billing_year integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_email text := auth.email();
  v_period text;
  v_pol public.support_fee_annual_policies;
  v_existing public.support_fee_assessments;
  v_area numeric;
  v_living numeric;
  v_basis text;
  v_debt numeric;
  v_over numeric;
  v_base numeric;
  v_early numeric;
  v_late numeric;
  v_final numeric;
  v_rule text;
  v_qual text;
  v_reason text;
  v_now timestamptz := now();
  v_dedicated numeric;
  v_applied_credit numeric;
  v_applied_pay numeric;
  v_from_balance numeric;
  v_new_debt numeric;
  v_new_over numeric;
  v_remaining numeric;
  v_status text;
  v_note text;
  v_ledger_id bigint;
  v_id uuid;
  v_tariff record;
  v_version_id uuid;
  v_rate numeric;
  v_deadline timestamptz;
  v_subject text;
  v_launch integer;
  v_disc jsonb;
  v_pen jsonb;
begin
  if v_email is null or length(btrim(v_email)) = 0 then
    raise exception 'finalize_support_fee_assessment: authentication required' using errcode = '42501';
  end if;
  if not (
    public.has_staff_role('администрация')
    or public.has_staff_role('бухгалтер')
  ) then
    raise exception 'finalize_support_fee_assessment: not allowed' using errcode = '42501';
  end if;
  if p_billing_year is null or p_billing_year < 2000 or p_billing_year > 2100 then
    raise exception 'finalize_support_fee_assessment: invalid billing year' using errcode = '22023';
  end if;

  v_launch := public.complex_launch_year();
  if v_launch is not null and p_billing_year <= v_launch then
    return jsonb_build_object(
      'applied', false,
      'idempotent', false,
      'reason', 'launch_year_blocks_charge',
      'launch_year', v_launch,
      'min_charge_year', v_launch + 1,
      'billing_year', p_billing_year,
      'amount', 0
    );
  end if;

  v_period := p_billing_year::text;

  select a.* into v_existing
  from public.support_fee_assessments as a
  where a.property_id = p_property_id
    and a.billing_year = p_billing_year
    and a.status is distinct from 'void'
    and a.status is distinct from 'corrected'
  order by a.created_at desc
  limit 1;

  if found then
    return jsonb_build_object(
      'applied', false,
      'idempotent', true,
      'status', v_existing.status,
      'assessment_id', v_existing.id,
      'base_amount', v_existing.base_amount,
      'final_amount', v_existing.final_amount,
      'remaining_due', v_existing.remaining_due,
      'pricing_rule', v_existing.pricing_rule,
      'early_deadline_at', v_existing.early_deadline_at,
      'tariff_version_id', v_existing.tariff_version_id,
      'area_sqm_snapshot', v_existing.area_sqm_snapshot,
      'quantity_basis_snapshot', v_existing.quantity_basis_snapshot,
      'living_area_sqm_snapshot', v_existing.living_area_sqm_snapshot,
      'rate_eur_per_sqm_year_snapshot', v_existing.rate_eur_per_sqm_year_snapshot
    );
  end if;

  select
    greatest(0, round(coalesce(p.debt, 0)::numeric, 2)),
    greatest(0, round(coalesce(p.overpayment, 0)::numeric, 2))
    into v_debt, v_over
  from public.properties as p
  where p.id = p_property_id
  for update;

  if not found then
    raise exception 'finalize_support_fee_assessment: property not found' using errcode = 'P0002';
  end if;

  if exists (
    select 1 from public.support_fee_ledger as l
    where l.property_id = p_property_id
      and l.kind = 'charge'
      and l.period = v_period
  ) then
    return jsonb_build_object(
      'applied', false,
      'idempotent', true,
      'reason', 'charge_already_exists'
    );
  end if;

  v_subject := public.property_tariff_subject_kind(p_property_id);
  select r.* into v_tariff
  from public.resolve_support_tariff_for_year(p_billing_year, v_subject) as r;

  v_version_id := v_tariff.tariff_version_id;
  v_rate := v_tariff.rate;

  select coalesce(tv.quantity_basis, 'gross_area')
    into v_basis
  from public.tariff_versions as tv
  where tv.id = v_version_id;

  v_basis := public.support_fee_normalize_quantity_basis(v_basis);

  -- area_sqm_snapshot stores billed м² (gross or ideal-parts), not always gross area.
  select q.quantity_sqm, q.living_area_sqm
    into v_area, v_living
  from public.support_fee_quantity_sqm(p_property_id, v_basis, true) as q;

  v_base := round(v_area * v_rate, 2);

  select * into v_pol
  from public.support_fee_annual_policies as p
  where p.billing_year = p_billing_year
    and p.status in ('published','closed')
  for update;

  if v_base <= 0 then
    return jsonb_build_object(
      'applied', false,
      'amount', 0,
      'reason', 'zero_base',
      'quantity_basis', v_basis,
      'area_sqm_snapshot', v_area
    );
  end if;

  select coalesce(sum(l.amount), 0)
    into v_dedicated
  from public.support_fee_ledger as l
  where l.property_id = p_property_id
    and l.kind = 'payment'
    and l.period = v_period;

  v_final := v_base;
  v_rule := 'standard';
  v_qual := 'not_checked';
  if v_pol.id is null or v_pol.enabled is not true then
    v_early := v_base;
    v_late := v_base;
    v_deadline := (
      ((p_billing_year - 1)::text || '-12-31 23:59:00')::timestamp
      at time zone 'Europe/Sofia'
    );
    v_reason := 'policy_disabled';
  else
    v_early := round(v_base * (1 - v_pol.early_discount_percent / 100), 2);
    v_late := round(v_base * (1 + v_pol.late_increase_percent / 100), 2);
    v_deadline := v_pol.early_payment_deadline;
    v_reason := 'policy_present_standard_finalize';
  end if;

  v_applied_credit := least(v_over, v_final);
  v_applied_pay := least(coalesce(v_dedicated, 0), v_applied_credit);
  v_from_balance := round(v_applied_credit - v_applied_pay, 2);

  if v_final <= v_over then
    v_new_debt := v_debt;
    v_new_over := round(v_over - v_final, 2);
  else
    v_new_debt := round(v_debt + (v_final - v_over), 2);
    v_new_over := 0;
  end if;

  v_remaining := round(v_final - v_applied_credit, 2);
  v_status := case when v_remaining <= 0 then 'paid' else 'open' end;
  v_note := 'Начисление таксы за ' || v_period;

  begin
    insert into public.support_fee_ledger (
      property_id, kind, amount, period, note, recorded_by, debt_after, overpayment_after, effective_at
    ) values (
      p_property_id, 'charge', v_final, v_period, v_note, btrim(v_email), v_new_debt, v_new_over, v_now
    )
    returning id into v_ledger_id;
  exception
    when unique_violation then
      return jsonb_build_object(
        'applied', false,
        'idempotent', true,
        'reason', 'charge_already_exists'
      );
  end;

  update public.properties
     set debt = v_new_debt,
         overpayment = v_new_over
   where id = p_property_id;

  insert into public.support_fee_assessments (
    property_id, billing_year, policy_id, charge_ledger_id,
    base_amount, discount_percent, increase_percent,
    early_amount, late_amount, early_deadline_at,
    pricing_rule, pricing_reason_code, qualification_status, qualification_checked_at,
    available_credit_at_check, amount_covered_at_check, dedicated_payment_at_check,
    applied_credit_amount, applied_payment_amount,
    final_amount, remaining_due, balance_before, balance_after,
    status, created_by_email, finalized_at, finalized_by_email,
    tariff_version_id, area_sqm_snapshot, rate_eur_per_sqm_year_snapshot,
    quantity_basis_snapshot, living_area_sqm_snapshot
  ) values (
    p_property_id,
    p_billing_year,
    case when v_pol.id is null or v_pol.enabled is not true then null else v_pol.id end,
    v_ledger_id,
    v_base,
    case when v_pol.id is null or v_pol.enabled is not true then 0 else v_pol.early_discount_percent end,
    case when v_pol.id is null or v_pol.enabled is not true then 0 else v_pol.late_increase_percent end,
    v_early,
    v_late,
    v_deadline,
    v_rule, v_reason, v_qual, v_now,
    v_over,
    least(v_over, v_base),
    coalesce(v_dedicated, 0),
    v_from_balance, v_applied_pay,
    v_final, v_remaining, v_over, v_new_over,
    v_status, btrim(v_email), v_now, btrim(v_email),
    v_version_id, v_area, v_rate,
    v_basis, v_living
  )
  returning id into v_id;

  if v_from_balance > 0 then
    insert into public.support_fee_allocations (
      assessment_id, ledger_entry_id, amount, allocation_type, created_by_email
    ) values (
      v_id, v_ledger_id, v_from_balance, 'credit', btrim(v_email)
    );
  end if;
  if v_applied_pay > 0 then
    insert into public.support_fee_allocations (
      assessment_id, ledger_entry_id, amount, allocation_type, created_by_email
    ) values (
      v_id, v_ledger_id, v_applied_pay, 'payment', btrim(v_email)
    );
  end if;

  if v_pol.id is not null and v_pol.enabled is true then
    if v_now <= v_deadline then
      v_disc := public.apply_support_fee_early_discount(v_id, v_now);
    else
      v_pen := public.apply_support_fee_late_penalty(v_id, v_now);
    end if;
  end if;

  select a.final_amount, a.remaining_due, a.pricing_rule, a.status
    into v_final, v_remaining, v_rule, v_status
  from public.support_fee_assessments as a
  where a.id = v_id;

  return jsonb_build_object(
    'applied', true,
    'status', v_status,
    'assessment_id', v_id,
    'base_amount', v_base,
    'final_amount', v_final,
    'remaining_due', v_remaining,
    'pricing_rule', v_rule,
    'early_deadline_at', v_deadline,
    'tariff_version_id', v_version_id,
    'area_sqm_snapshot', v_area,
    'quantity_basis_snapshot', v_basis,
    'living_area_sqm_snapshot', v_living,
    'rate_eur_per_sqm_year_snapshot', v_rate,
    'subject_kind', v_subject,
    'early_discount', v_disc,
    'late_penalty', v_pen
  );
end;
$function$;

revoke all on function public.finalize_support_fee_assessment(bigint, integer) from public;
revoke all on function public.finalize_support_fee_assessment(bigint, integer) from anon;
grant execute on function public.finalize_support_fee_assessment(bigint, integer) to authenticated;
grant execute on function public.finalize_support_fee_assessment(bigint, integer) to service_role;

create or replace function public.support_fee_assessment_snapshot_immutable_trg()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if tg_op = 'UPDATE' then
    if current_setting('uk.support_fee_allow_tariff_reprice', true) = '1'
       or current_setting('uk.support_fee_allow_policy_ops', true) = '1' then
      return new;
    end if;
    if old.tariff_version_id is distinct from new.tariff_version_id
       or old.area_sqm_snapshot is distinct from new.area_sqm_snapshot
       or old.rate_eur_per_sqm_year_snapshot is distinct from new.rate_eur_per_sqm_year_snapshot
       or old.quantity_basis_snapshot is distinct from new.quantity_basis_snapshot
       or old.living_area_sqm_snapshot is distinct from new.living_area_sqm_snapshot
       or old.base_amount is distinct from new.base_amount
       or old.early_amount is distinct from new.early_amount
       or old.late_amount is distinct from new.late_amount
       or old.discount_percent is distinct from new.discount_percent
       or old.increase_percent is distinct from new.increase_percent
       or old.pricing_rule is distinct from new.pricing_rule
       or old.final_amount is distinct from new.final_amount then
      raise exception
        'support_fee_assessments: pricing snapshot is immutable; use correction ledger'
        using errcode = '22023';
    end if;
  end if;
  return new;
end;
$fn$;

commit;
