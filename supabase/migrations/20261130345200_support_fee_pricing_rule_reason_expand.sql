-- Expand pricing_rule / pricing_reason_code checks for individual terms + unpaid-principal late.

begin;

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

-- Re-install early function with allowed reason code (idempotent replace).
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
  if v_a.late_penalty_ledger_id is not null or public.support_fee_legacy_baked_late(v_a) then
    return jsonb_build_object('applied', false, 'reason', 'late_already_applied');
  end if;
  if v_a.early_deadline_at is null
     or coalesce(v_a.discount_percent, 0) <= 0
     or coalesce(v_a.early_amount, 0) <= 0 then
    return jsonb_build_object('applied', false, 'reason', 'no_early_policy');
  end if;

  v_year_start := public.support_fee_year_start(v_a.billing_year);
  if v_as_of >= v_year_start then
    return jsonb_build_object('applied', false, 'reason', 'after_year_start');
  end if;
  if v_as_of > v_a.early_deadline_at then
    return jsonb_build_object('applied', false, 'reason', 'after_deadline');
  end if;

  v_need := round(coalesce(v_a.early_amount, 0), 2);
  v_covered := public.support_fee_allocated_toward_early(v_a.id, v_a.early_deadline_at);
  if v_covered + 0.001 < v_need then
    return jsonb_build_object('applied', false, 'reason', 'not_fully_covered', 'covered', v_covered, 'need', v_need);
  end if;

  v_discount := round(greatest(0, coalesce(v_a.base_amount, 0) - coalesce(v_a.early_amount, 0)), 2);
  if v_discount <= 0 then
    return jsonb_build_object('applied', false, 'reason', 'zero_discount');
  end if;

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
      coalesce(nullif(btrim(v_email), ''), 'system'), v_new_debt, v_new_over, v_as_of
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
    'applied', true, 'assessment_id', v_a.id, 'discount_ledger_id', v_ledger_id,
    'discount_amount', v_discount, 'covered_sum', v_covered,
    'remaining_due', greatest(0, round(v_remaining - least(v_discount, v_remaining), 2))
  );
end;
$fn$;

commit;
