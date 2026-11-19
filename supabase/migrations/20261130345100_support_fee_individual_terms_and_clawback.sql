-- Individual assessment terms (admin-only from year_start) +
-- early-discount clawback when payment reverse removes eligibility.

begin;

create or replace function public.support_fee_individual_terms_unlocked(
  p_billing_year integer,
  p_as_of timestamptz default null
)
returns boolean
language sql
stable
set search_path to ''
as $$
  select coalesce(p_as_of, public.support_fee_clock_now())
    >= public.support_fee_year_start(p_billing_year);
$$;

revoke all on function public.support_fee_individual_terms_unlocked(integer, timestamptz) from public, anon;
grant execute on function public.support_fee_individual_terms_unlocked(integer, timestamptz)
  to authenticated, service_role;

create or replace function public.support_fee_is_admin_role()
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select public.has_staff_role('администрация');
$$;

-- Reverse an active early_discount ledger for an assessment (idempotent).
create or replace function public.reverse_support_fee_early_discount(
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
  if v_a.early_discount_ledger_id is null then
    return jsonb_build_object('applied', false, 'reason', 'no_early_discount', 'idempotent', true);
  end if;

  select * into v_led from public.support_fee_ledger where id = v_a.early_discount_ledger_id for update;
  if not found or v_led.kind is distinct from 'early_discount' then
    return jsonb_build_object('applied', false, 'reason', 'ledger_missing');
  end if;
  if exists (
    select 1 from public.support_fee_ledger r
    where r.kind = 'early_discount_reversal' and r.reverses_ledger_id = v_led.id
  ) then
    return jsonb_build_object('applied', false, 'reason', 'already_reversed', 'idempotent', true);
  end if;

  v_amt := round(coalesce(v_led.amount, 0), 2);
  select greatest(0, round(coalesce(debt, 0), 2)), greatest(0, round(coalesce(overpayment, 0), 2))
    into v_debt, v_over
  from public.properties where id = v_a.property_id for update;

  -- Claw back discount: increase remaining; reduce overpayment first then raise debt.
  if v_over >= v_amt then
    v_new_over := round(v_over - v_amt, 2);
    v_new_debt := v_debt;
  else
    v_new_over := 0;
    v_new_debt := round(v_debt + (v_amt - v_over), 2);
  end if;

  insert into public.support_fee_ledger (
    property_id, kind, amount, period, note, recorded_by,
    debt_after, overpayment_after, effective_at, reverses_ledger_id
  ) values (
    v_a.property_id,
    'early_discount_reversal',
    v_amt,
    v_a.billing_year::text,
    coalesce(nullif(btrim(p_reason), ''), 'Отмена стандартной скидки'),
    coalesce(nullif(btrim(v_email), ''), 'system'),
    v_new_debt,
    v_new_over,
    v_as_of,
    v_led.id
  )
  returning id into v_rev_id;

  perform set_config('uk.support_fee_allow_policy_ops', '1', true);

  update public.support_fee_assessments
     set remaining_due = round(coalesce(remaining_due, 0) + v_amt, 2),
         final_amount = round(coalesce(base_amount, 0), 2),
         status = 'open',
         pricing_rule = 'standard',
         pricing_reason_code = 'early_discount_reversed',
         early_discount_ledger_id = null,
         qualification_status = 'not_qualified'
   where id = v_a.id;

  update public.properties
     set debt = v_new_debt, overpayment = v_new_over
   where id = v_a.property_id;

  return jsonb_build_object(
    'applied', true,
    'reversal_ledger_id', v_rev_id,
    'amount', v_amt
  );
end;
$fn$;

revoke all on function public.reverse_support_fee_early_discount(uuid, text, timestamptz) from public, anon;
grant execute on function public.reverse_support_fee_early_discount(uuid, text, timestamptz)
  to authenticated, service_role;

-- Recheck early eligibility after payment reverse (clawback or keep).
create or replace function public.recheck_support_fee_early_after_payment_change(
  p_assessment_id uuid,
  p_as_of timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_a public.support_fee_assessments;
  v_as_of timestamptz := coalesce(p_as_of, public.support_fee_clock_now());
  v_covered numeric;
  v_need numeric;
  v_rev jsonb;
  v_apply jsonb;
begin
  select * into v_a from public.support_fee_assessments where id = p_assessment_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  -- Individual discount is admin decision — never claw back here.
  if coalesce(v_a.individual_discount_percent, 0) > 0 then
    return jsonb_build_object('ok', true, 'reason', 'individual_discount_kept');
  end if;

  if v_a.early_discount_ledger_id is null then
    -- Maybe newly eligible
    v_apply := public.apply_support_fee_early_discount(p_assessment_id, least(v_as_of, coalesce(v_a.early_deadline_at, v_as_of)));
    return jsonb_build_object('ok', true, 'apply', v_apply);
  end if;

  v_need := round(coalesce(v_a.early_amount, 0), 2);
  v_covered := public.support_fee_allocated_toward_early(v_a.id, v_a.early_deadline_at);
  if v_covered + 0.001 >= v_need then
    return jsonb_build_object('ok', true, 'reason', 'still_qualified', 'covered', v_covered);
  end if;

  v_rev := public.reverse_support_fee_early_discount(
    p_assessment_id,
    'Отмена скидки: после отмены оплаты сумма до срока недостаточна',
    v_as_of
  );
  return jsonb_build_object('ok', true, 'clawback', v_rev, 'covered', v_covered, 'need', v_need);
end;
$fn$;

revoke all on function public.recheck_support_fee_early_after_payment_change(uuid, timestamptz) from public, anon;
grant execute on function public.recheck_support_fee_early_after_payment_change(uuid, timestamptz)
  to authenticated, service_role;

-- Apply / replace individual discount amount vs base (delta ledger).
create or replace function public.apply_support_fee_individual_discount_delta(
  p_assessment_id uuid,
  p_target_percent numeric,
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
  v_target numeric;
  v_current numeric := 0;
  v_delta numeric;
  v_debt numeric;
  v_over numeric;
  v_new_debt numeric;
  v_new_over numeric;
  v_ledger_id bigint;
  v_kind text;
  v_base numeric;
  v_surcharge numeric := 0;
begin
  select * into v_a from public.support_fee_assessments where id = p_assessment_id for update;
  if not found then
    return jsonb_build_object('applied', false, 'reason', 'not_found');
  end if;

  v_base := round(coalesce(v_a.base_amount, 0), 2);
  v_target := round(v_base * greatest(0, coalesce(p_target_percent, 0)) / 100.0, 2);

  -- Current discount from active early or individual ledgers (net of reversals).
  select coalesce(round(sum(
    case when l.kind in ('early_discount', 'individual_discount') then l.amount
         when l.kind in ('early_discount_reversal', 'individual_discount_reversal') then -l.amount
         else 0 end
  )::numeric, 2), 0)
    into v_current
  from public.support_fee_ledger l
  where l.property_id = v_a.property_id
    and l.period = v_a.billing_year::text
    and l.kind in (
      'early_discount', 'early_discount_reversal',
      'individual_discount', 'individual_discount_reversal'
    );

  v_delta := round(v_target - coalesce(v_current, 0), 2);
  if abs(v_delta) < 0.005 then
    return jsonb_build_object('applied', false, 'reason', 'no_delta', 'idempotent', true, 'target', v_target);
  end if;

  -- If increasing discount (negative remaining impact): reduce remaining / raise overpay.
  -- If decreasing (claw back): raise remaining.
  select greatest(0, round(coalesce(debt, 0), 2)), greatest(0, round(coalesce(overpayment, 0), 2))
    into v_debt, v_over
  from public.properties where id = v_a.property_id for update;

  if v_delta > 0 then
    v_kind := 'individual_discount';
    if v_delta <= v_debt then
      v_new_debt := round(v_debt - v_delta, 2);
      v_new_over := v_over;
    else
      v_new_debt := 0;
      v_new_over := round(v_over + (v_delta - v_debt), 2);
    end if;
  else
    v_kind := 'individual_discount_reversal';
    v_delta := abs(v_delta);
    if v_over >= v_delta then
      v_new_over := round(v_over - v_delta, 2);
      v_new_debt := v_debt;
    else
      v_new_over := 0;
      v_new_debt := round(v_debt + (v_delta - v_over), 2);
    end if;
  end if;

  insert into public.support_fee_ledger (
    property_id, kind, amount, period, note, recorded_by,
    debt_after, overpayment_after, effective_at
  ) values (
    v_a.property_id,
    v_kind,
    abs(v_target - coalesce(v_current, 0)),
    v_a.billing_year::text,
    format('Индивидуальная скидка %s%% (цель %s €). %s',
      trim(to_char(coalesce(p_target_percent, 0), 'FM999990.##')),
      trim(to_char(v_target, 'FM999990.00')),
      coalesce(nullif(btrim(p_reason), ''), '')),
    coalesce(nullif(btrim(v_email), ''), 'system'),
    v_new_debt,
    v_new_over,
    v_as_of
  )
  returning id into v_ledger_id;

  perform set_config('uk.support_fee_allow_policy_ops', '1', true);

  if v_a.late_penalty_ledger_id is not null then
    select round(coalesce(amount, 0), 2) into v_surcharge
    from public.support_fee_ledger where id = v_a.late_penalty_ledger_id;
  end if;

  update public.support_fee_assessments
     set remaining_due = case
           when v_kind = 'individual_discount'
             then greatest(0, round(coalesce(remaining_due, 0) - abs(v_target - coalesce(v_current, 0)), 2))
           else round(coalesce(remaining_due, 0) + abs(v_target - coalesce(v_current, 0)), 2)
         end,
         final_amount = round(v_base + coalesce(v_surcharge, 0) - v_target, 2),
         individual_discount_percent = coalesce(p_target_percent, 0),
         individual_discount_ledger_id = v_ledger_id,
         early_discount_ledger_id = case
           when coalesce(p_target_percent, 0) > 0 then null
           else early_discount_ledger_id
         end,
         pricing_rule = case
           when coalesce(p_target_percent, 0) > 0 then 'individual_discount'
           when late_penalty_ledger_id is not null then 'late'
           else 'standard'
         end,
         pricing_reason_code = case
           when coalesce(p_target_percent, 0) > 0 then 'individual_discount_applied'
           when late_penalty_ledger_id is not null then 'unpaid_principal_at_year_start'
           else pricing_reason_code
         end,
         status = case
           when (
             case
               when v_kind = 'individual_discount'
                 then greatest(0, round(coalesce(remaining_due, 0) - abs(v_target - coalesce(v_current, 0)), 2))
               else round(coalesce(remaining_due, 0) + abs(v_target - coalesce(v_current, 0)), 2)
             end
           ) <= 0 then 'paid'
           else 'open'
         end
   where id = v_a.id;

  update public.properties set debt = v_new_debt, overpayment = v_new_over where id = v_a.property_id;

  return jsonb_build_object(
    'applied', true,
    'ledger_id', v_ledger_id,
    'kind', v_kind,
    'target_discount', v_target,
    'previous_discount', v_current
  );
end;
$fn$;

revoke all on function public.apply_support_fee_individual_discount_delta(uuid, numeric, text, timestamptz)
  from public, anon;
grant execute on function public.apply_support_fee_individual_discount_delta(uuid, numeric, text, timestamptz)
  to authenticated, service_role;

create or replace function public.set_support_fee_assessment_terms(
  p_assessment_id uuid,
  p_surcharge_mode text,
  p_individual_discount_percent numeric,
  p_reason text,
  p_idempotency_key uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_email text := auth.email();
  v_a public.support_fee_assessments;
  v_as_of timestamptz := public.support_fee_clock_now();
  v_mode text := lower(btrim(coalesce(p_surcharge_mode, 'policy')));
  v_pct numeric := coalesce(p_individual_discount_percent, 0);
  v_old_mode text;
  v_old_pct numeric;
  v_ledger_ids jsonb := '[]'::jsonb;
  v_disc jsonb;
  v_waive jsonb;
  v_hist_id bigint;
  v_terms_ledger bigint;
begin
  if not public.support_fee_is_admin_role() then
    raise exception 'set_support_fee_assessment_terms: admin only';
  end if;
  if p_assessment_id is null then
    raise exception 'set_support_fee_assessment_terms: assessment required';
  end if;
  if nullif(btrim(p_reason), '') is null then
    raise exception 'set_support_fee_assessment_terms: reason required';
  end if;
  if v_mode not in ('policy', 'waive') then
    raise exception 'set_support_fee_assessment_terms: invalid surcharge_mode';
  end if;
  if v_pct not in (0, 5, 10) then
    raise exception 'set_support_fee_assessment_terms: discount must be 0, 5 or 10';
  end if;

  select * into v_a from public.support_fee_assessments where id = p_assessment_id for update;
  if not found then
    raise exception 'set_support_fee_assessment_terms: not found';
  end if;
  if v_a.status in ('void', 'corrected') then
    raise exception 'set_support_fee_assessment_terms: inactive assessment';
  end if;
  if coalesce(v_a.opening_import, false) then
    raise exception 'set_support_fee_assessment_terms: opening import blocked';
  end if;

  if not public.support_fee_individual_terms_unlocked(v_a.billing_year, v_as_of) then
    raise exception 'set_support_fee_assessment_terms: terms_locked_until_year_start'
      using errcode = 'P0001',
            detail = format('available from %s', public.support_fee_year_start(v_a.billing_year));
  end if;

  v_old_mode := coalesce(nullif(btrim(v_a.surcharge_mode), ''), 'policy');
  v_old_pct := coalesce(v_a.individual_discount_percent, 0);

  if v_old_mode = v_mode and v_old_pct = v_pct then
    return jsonb_build_object(
      'applied', false,
      'idempotent', true,
      'reason', 'unchanged',
      'assessment_id', v_a.id
    );
  end if;

  -- Surcharge mode waive: preempt or post-waive existing late.
  if v_mode = 'waive' and v_a.late_penalty_ledger_id is not null
     and v_a.penalty_waive_ledger_id is null then
    v_waive := public.waive_support_fee_late_increase(
      p_assessment_id,
      p_reason,
      coalesce(p_idempotency_key, gen_random_uuid())
    );
    v_ledger_ids := v_ledger_ids || jsonb_build_array(v_waive);
  end if;

  -- Individual discount delta (replaces standard; not stacked).
  if v_pct is distinct from v_old_pct or v_pct > 0 then
    -- If switching to individual while early active, delta function nets against early amount.
    v_disc := public.apply_support_fee_individual_discount_delta(
      p_assessment_id, v_pct, p_reason, v_as_of
    );
    v_ledger_ids := v_ledger_ids || jsonb_build_array(v_disc);
  end if;

  perform set_config('uk.support_fee_allow_policy_ops', '1', true);

  update public.support_fee_assessments
     set surcharge_mode = v_mode,
         individual_discount_percent = v_pct,
         terms_updated_at = v_as_of,
         terms_updated_by_email = coalesce(nullif(btrim(v_email), ''), 'system'),
         terms_reason = btrim(p_reason)
   where id = p_assessment_id;

  -- terms_change is audited in support_fee_assessment_terms_history (ledger amount must be > 0).
  v_terms_ledger := null;

  insert into public.support_fee_assessment_terms_history (
    assessment_id, property_id, billing_year, changed_at, changed_by_email, reason,
    old_surcharge_mode, new_surcharge_mode,
    old_individual_discount_percent, new_individual_discount_percent,
    ledger_ids
  )
  select
    a.id, a.property_id, a.billing_year, v_as_of,
    coalesce(nullif(btrim(v_email), ''), 'system'),
    btrim(p_reason),
    v_old_mode, v_mode, v_old_pct, v_pct, v_ledger_ids
  from public.support_fee_assessments a
  where a.id = p_assessment_id
  returning id into v_hist_id;

  return jsonb_build_object(
    'applied', true,
    'assessment_id', p_assessment_id,
    'surcharge_mode', v_mode,
    'individual_discount_percent', v_pct,
    'history_id', v_hist_id,
    'ledger_ids', v_ledger_ids,
    'as_of', v_as_of
  );
end;
$fn$;

revoke all on function public.set_support_fee_assessment_terms(uuid, text, numeric, text, uuid)
  from public, anon;
grant execute on function public.set_support_fee_assessment_terms(uuid, text, numeric, text, uuid)
  to authenticated, service_role;

-- Patch reverse_support_payment: after restoring allocations, recheck early on touched assessments.
-- Keep body compatible by wrapping via a thin trigger on payment_reversal insert.
create or replace function public.trg_support_fee_payment_reversal_recheck_early()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_row record;
begin
  if new.kind is distinct from 'payment_reversal' then
    return new;
  end if;
  for v_row in
    select distinct a.assessment_id
    from public.support_fee_allocations a
    where a.ledger_entry_id = new.reverses_ledger_id
       or a.ledger_entry_id = new.id
  loop
    perform public.recheck_support_fee_early_after_payment_change(v_row.assessment_id, new.effective_at);
  end loop;
  return new;
end;
$fn$;

drop trigger if exists trg_support_fee_payment_reversal_recheck_early on public.support_fee_ledger;
create trigger trg_support_fee_payment_reversal_recheck_early
  after insert on public.support_fee_ledger
  for each row
  when (new.kind = 'payment_reversal')
  execute function public.trg_support_fee_payment_reversal_recheck_early();

commit;
