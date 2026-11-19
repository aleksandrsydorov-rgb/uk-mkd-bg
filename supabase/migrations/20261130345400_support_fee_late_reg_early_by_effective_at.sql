-- Late-registered payments: standard early discount follows payment effective_at
-- (cumulative cover by deadline), not the wall-clock moment of registration.
-- Also: if late surcharge already exists but early cover is later proven, reverse
-- the surcharge then grant early — separate ledger ops, no history rewrite.

begin;

-- Reverse late first (called from early apply when late-reg payments prove early cover).
create or replace function public.reverse_support_fee_late_penalty(
  p_assessment_id uuid,
  p_reason text,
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
  v_led public.support_fee_ledger;
  v_debt numeric;
  v_over numeric;
  v_new_debt numeric;
  v_new_over numeric;
  v_rev_id bigint;
  v_amt numeric;
begin
  select * into v_a from public.support_fee_assessments where id = p_assessment_id for update;
  if not found then
    return jsonb_build_object('applied', false, 'reason', 'not_found');
  end if;
  if v_a.late_penalty_ledger_id is null then
    return jsonb_build_object('applied', false, 'reason', 'no_late_penalty', 'idempotent', true);
  end if;

  select * into v_led from public.support_fee_ledger where id = v_a.late_penalty_ledger_id for update;
  if not found or v_led.kind is distinct from 'late_penalty' then
    return jsonb_build_object('applied', false, 'reason', 'ledger_missing');
  end if;
  if exists (
    select 1 from public.support_fee_ledger r
    where r.kind in ('late_increase_waive', 'late_penalty_reversal')
      and r.reverses_ledger_id = v_led.id
  ) then
    update public.support_fee_assessments
       set late_penalty_ledger_id = null
     where id = v_a.id and late_penalty_ledger_id = v_led.id;
    return jsonb_build_object('applied', false, 'reason', 'already_reversed', 'idempotent', true);
  end if;

  v_amt := round(coalesce(v_led.amount, 0), 2);
  select greatest(0, round(coalesce(debt, 0), 2)), greatest(0, round(coalesce(overpayment, 0), 2))
    into v_debt, v_over
  from public.properties where id = v_a.property_id for update;

  if v_debt >= v_amt then
    v_new_debt := round(v_debt - v_amt, 2);
    v_new_over := v_over;
  else
    v_new_debt := 0;
    v_new_over := round(v_over + (v_amt - v_debt), 2);
  end if;

  perform set_config('uk.support_fee_allow_policy_ops', '1', true);

  insert into public.support_fee_ledger (
    property_id, kind, amount, period, note, recorded_by,
    debt_after, overpayment_after, effective_at, reverses_ledger_id
  ) values (
    v_a.property_id,
    'late_penalty_reversal',
    v_amt,
    v_a.billing_year::text,
    coalesce(nullif(btrim(p_reason), ''), 'Отмена надбавки'),
    coalesce(nullif(btrim(v_email), ''), 'system'),
    v_new_debt,
    v_new_over,
    v_as_of,
    v_led.id
  ) returning id into v_rev_id;

  update public.support_fee_assessments
     set late_penalty_ledger_id = null,
         remaining_due = greatest(0, round(coalesce(remaining_due, 0) - v_amt, 2)),
         final_amount = greatest(0, round(coalesce(final_amount, 0) - v_amt, 2)),
         pricing_rule = case
           when early_discount_ledger_id is not null then 'early_full_payment'
           when coalesce(individual_discount_percent, 0) > 0 then 'individual_discount'
           else 'standard'
         end,
         surcharge_unpaid_principal_snapshot = null
   where id = v_a.id;

  update public.properties set debt = v_new_debt, overpayment = v_new_over where id = v_a.property_id;

  return jsonb_build_object(
    'applied', true,
    'assessment_id', v_a.id,
    'reversal_ledger_id', v_rev_id,
    'amount', v_amt
  );
end;
$fn$;

revoke all on function public.reverse_support_fee_late_penalty(uuid, text, timestamptz)
  from public, anon;
grant execute on function public.reverse_support_fee_late_penalty(uuid, text, timestamptz)
  to authenticated, service_role;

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
  v_eff timestamptz;
  v_late_rev jsonb;
begin
  if p_assessment_id is null then
    return jsonb_build_object('applied', false, 'reason', 'missing_assessment');
  end if;

  select * into v_a from public.support_fee_assessments as a where a.id = p_assessment_id for update;
  if not found then
    return jsonb_build_object('applied', false, 'reason', 'not_found');
  end if;
  if v_a.status in ('void', 'corrected') then
    return jsonb_build_object('applied', false, 'reason', 'inactive');
  end if;
  if public.support_fee_legacy_baked_early(v_a) then
    return jsonb_build_object('applied', false, 'reason', 'legacy_baked_early', 'idempotent', true);
  end if;
  if v_a.early_discount_ledger_id is not null then
    return jsonb_build_object('applied', false, 'reason', 'already_discounted', 'idempotent', true);
  end if;
  if coalesce(v_a.individual_discount_percent, 0) > 0 then
    return jsonb_build_object('applied', false, 'reason', 'individual_discount_active');
  end if;
  if v_a.early_deadline_at is null
     or coalesce(v_a.discount_percent, 0) <= 0
     or coalesce(v_a.early_amount, 0) <= 0 then
    return jsonb_build_object('applied', false, 'reason', 'no_early_policy');
  end if;

  -- Coverage uses payment effective_at ≤ deadline (not registration time).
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

  -- If a late surcharge was applied before late-registered early payments arrived,
  -- reverse it first (traceable), then grant early.
  if v_a.late_penalty_ledger_id is not null then
    v_late_rev := public.reverse_support_fee_late_penalty(
      v_a.id,
      'Коррекция: платежи до срока подтвердили право на стандартную скидку',
      v_as_of
    );
    select * into v_a from public.support_fee_assessments as a where a.id = p_assessment_id for update;
    if v_a.late_penalty_ledger_id is not null then
      return jsonb_build_object(
        'applied', false,
        'reason', 'late_reversal_failed',
        'late_rev', v_late_rev
      );
    end if;
  elsif public.support_fee_legacy_baked_late(v_a) then
    return jsonb_build_object('applied', false, 'reason', 'late_already_applied', 'covered', v_covered);
  end if;

  v_discount := round(greatest(0, coalesce(v_a.base_amount, 0) - coalesce(v_a.early_amount, 0)), 2);
  if v_discount <= 0 then
    return jsonb_build_object('applied', false, 'reason', 'zero_discount');
  end if;

  -- Discount effective_at = when cover completed (≤ deadline), not registration clock.
  select coalesce(max(l.effective_at), v_a.early_deadline_at)
    into v_eff
  from public.support_fee_allocations al
  join public.support_fee_ledger l on l.id = al.ledger_entry_id
  where al.assessment_id = v_a.id
    and al.allocation_type = 'payment'
    and l.kind = 'payment'
    and coalesce(l.effective_at, l.created_at) <= v_a.early_deadline_at
    and not exists (
      select 1 from public.support_fee_ledger r
      where r.kind = 'payment_reversal' and r.reverses_ledger_id = l.id
    );
  v_eff := least(v_a.early_deadline_at, coalesce(v_eff, v_a.early_deadline_at));

  v_remaining := greatest(0, round(coalesce(v_a.remaining_due, 0), 2));
  perform set_config('uk.support_fee_allow_policy_ops', '1', true);

  select greatest(0, round(coalesce(p.debt, 0)::numeric, 2)),
         greatest(0, round(coalesce(p.overpayment, 0)::numeric, 2))
    into v_debt, v_over
  from public.properties as p where p.id = v_a.property_id for update;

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
      v_a.property_id, 'early_discount', v_discount, v_a.billing_year::text,
      format('Скидка по годовой политике %s%% — %s €',
        trim(to_char(v_pct, 'FM999990.##')), trim(to_char(v_discount, 'FM999990.00'))),
      coalesce(nullif(btrim(v_email), ''), 'system'), v_new_debt, v_new_over, v_eff
    ) returning id into v_ledger_id;
  exception when unique_violation then
    return jsonb_build_object('applied', false, 'reason', 'already_discounted', 'idempotent', true);
  end;

  update public.support_fee_assessments
     set remaining_due = greatest(0, round(remaining_due - least(v_discount, remaining_due), 2)),
         final_amount = round(coalesce(early_amount, base_amount - v_discount), 2),
         status = case when remaining_due - least(v_discount, remaining_due) <= 0 then 'paid' else status end,
         pricing_rule = 'early_full_payment',
         pricing_reason_code = 'early_fully_covered_by_payments',
         qualification_status = 'qualified',
         qualification_checked_at = v_as_of,
         amount_covered_at_check = v_covered,
         dedicated_payment_at_check = v_covered,
         early_discount_ledger_id = v_ledger_id
   where id = v_a.id;

  update public.properties set debt = v_new_debt, overpayment = v_new_over where id = v_a.property_id;

  return jsonb_build_object(
    'applied', true,
    'assessment_id', v_a.id,
    'discount_ledger_id', v_ledger_id,
    'discount_amount', v_discount,
    'covered_sum', v_covered,
    'effective_at', v_eff,
    'late_reversed', v_late_rev,
    'remaining_due', greatest(0, round(v_remaining - least(v_discount, v_remaining), 2))
  );
end;
$fn$;

commit;
