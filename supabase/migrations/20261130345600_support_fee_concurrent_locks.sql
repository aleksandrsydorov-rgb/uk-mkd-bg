-- Concurrent-safe late / terms: advisory lock + late idempotency key.
-- Fixes already_penalized check that treated any period reversal as covering all lates.

begin;

create or replace function public.support_fee_assessment_xact_lock(p_assessment_id uuid)
returns void
language plpgsql
set search_path to ''
as $fn$
begin
  if p_assessment_id is null then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sf_assess:' || p_assessment_id::text, 0));
end;
$fn$;

revoke all on function public.support_fee_assessment_xact_lock(uuid) from public, anon;
grant execute on function public.support_fee_assessment_xact_lock(uuid)
  to authenticated, service_role;

-- Preserve current set_terms body as _locked BEFORE wrapping.
do $$
declare
  v_def text;
begin
  if to_regprocedure('public.set_support_fee_assessment_terms_locked(uuid,text,numeric,text,uuid)') is null then
    v_def := pg_get_functiondef('public.set_support_fee_assessment_terms(uuid,text,numeric,text,uuid)'::regprocedure);
    v_def := replace(
      v_def,
      'CREATE OR REPLACE FUNCTION public.set_support_fee_assessment_terms(',
      'CREATE OR REPLACE FUNCTION public.set_support_fee_assessment_terms_locked('
    );
    execute v_def;
  end if;
end $$;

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
begin
  perform public.support_fee_assessment_xact_lock(p_assessment_id);
  return public.set_support_fee_assessment_terms_locked(
    p_assessment_id,
    p_surcharge_mode,
    p_individual_discount_percent,
    p_reason,
    p_idempotency_key
  );
end;
$fn$;

revoke all on function public.set_support_fee_assessment_terms(uuid, text, numeric, text, uuid)
  from public, anon;
grant execute on function public.set_support_fee_assessment_terms(uuid, text, numeric, text, uuid)
  to authenticated, service_role;

revoke all on function public.set_support_fee_assessment_terms_locked(uuid, text, numeric, text, uuid)
  from public, anon;
grant execute on function public.set_support_fee_assessment_terms_locked(uuid, text, numeric, text, uuid)
  to authenticated, service_role;

-- apply_late with lock + idempotency + corrected reversal detection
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
  v_idem uuid;
begin
  if p_assessment_id is null then
    return jsonb_build_object('applied', false, 'reason', 'missing_assessment');
  end if;

  perform public.support_fee_assessment_xact_lock(p_assessment_id);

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
             and r.reverses_ledger_id = l.id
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

  if v_a.early_deadline_at is not null then
    v_early := public.apply_support_fee_early_discount(v_a.id, v_a.early_deadline_at);
    if coalesce((v_early ->> 'applied')::boolean, false)
       or coalesce(v_early ->> 'reason', '') in ('already_discounted', 'legacy_baked_early') then
      return jsonb_build_object('applied', false, 'reason', 'early_resolved', 'early', v_early);
    end if;
  end if;

  select * into v_a
  from public.support_fee_assessments as a
  where a.id = p_assessment_id
  for update;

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

  perform set_config('uk.support_fee_allow_policy_ops', '1', true);
  v_idem := md5('sf_late:' || v_a.id::text)::uuid;

  begin
    insert into public.support_fee_ledger (
      property_id, kind, amount, period, note, recorded_by,
      debt_after, overpayment_after, effective_at, idempotency_key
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
      v_as_of,
      v_idem
    ) returning id into v_ledger_id;
  exception when unique_violation then
    return jsonb_build_object('applied', false, 'reason', 'already_penalized', 'idempotent', true);
  end;

  update public.support_fee_assessments
     set remaining_due = round(coalesce(remaining_due, 0) + v_penalty, 2),
         final_amount = round(coalesce(base_amount, 0) + v_penalty
           - case
               when coalesce(individual_discount_percent, 0) > 0
                 then round(coalesce(base_amount, 0) * individual_discount_percent / 100.0, 2)
               when early_discount_ledger_id is not null
                 then greatest(0, coalesce(base_amount, 0) - coalesce(early_amount, base_amount))
               else 0
             end, 2),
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

  update public.properties set debt = v_new_debt where id = v_a.property_id;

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
  perform public.support_fee_assessment_xact_lock(p_assessment_id);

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
    v_a.property_id, 'late_penalty_reversal', v_amt, v_a.billing_year::text,
    coalesce(nullif(btrim(p_reason), ''), 'Отмена надбавки'),
    coalesce(nullif(btrim(v_email), ''), 'system'),
    v_new_debt, v_new_over, v_as_of, v_led.id
  ) returning id into v_rev_id;

  update public.support_fee_ledger set idempotency_key = null where id = v_led.id;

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

-- payment advisory locks
create or replace function public.record_support_payment_internal(
  p_property_id bigint,
  p_amount numeric,
  p_billing_year integer,
  p_note text,
  p_idempotency_key uuid,
  p_effective_at timestamptz default null,
  p_waive_assessment_id uuid default null,
  p_waive_reason text default null,
  p_waive_idempotency_key uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_email text;
  v_debt numeric;
  v_over numeric;
  v_pay numeric;
  v_new_debt numeric;
  v_new_over numeric;
  v_note text;
  v_period text;
  v_ledger_id bigint;
  v_alloc_budget numeric;
  v_a public.support_fee_assessments;
  v_take numeric;
  v_left numeric;
  v_fin jsonb;
  v_existing public.support_fee_ledger;
  v_eff timestamptz;
  v_disc jsonb;
  v_waive jsonb;
  v_touched uuid[] := array[]::uuid[];
  v_year_due numeric := 0;
begin
  v_email := auth.email();
  if v_email is null or btrim(v_email) = '' then
    raise exception 'record_support_payment: authentication required'
      using errcode = '42501';
  end if;

  if not public.can_manage_support_fees() then
    raise exception 'record_support_payment: not allowed'
      using errcode = '42501';
  end if;

  if p_idempotency_key is null then
    raise exception 'record_support_payment: idempotency key is required'
      using errcode = '22023';
  end if;

  if p_amount is null then
    raise exception 'record_support_payment: amount is required'
      using errcode = '22023';
  end if;

  v_pay := round(p_amount, 2);
  if v_pay <= 0 then
    raise exception 'Сумма должна быть больше нуля'
      using errcode = '22023';
  end if;

  if p_billing_year is not null and (p_billing_year < 2000 or p_billing_year > 2100) then
    raise exception 'record_support_payment: invalid billing_year'
      using errcode = '22023';
  end if;

  v_note := btrim(coalesce(p_note, ''));
  if v_note = '' then
    v_note := 'Оплата таксы поддержки';
  end if;
  v_period := case
    when p_billing_year is null then null
    else p_billing_year::text
  end;
  v_eff := coalesce(p_effective_at, public.support_fee_clock_now());

  -- Serialize with late/terms: advisory on assessments before property row lock.
  if p_billing_year is not null then
    for v_a in
      select *
      from public.support_fee_assessments as a
      where a.property_id = p_property_id
        and a.billing_year = p_billing_year
        and a.status is distinct from 'void'
        and a.status is distinct from 'corrected'
    loop
      perform public.support_fee_assessment_xact_lock(v_a.id);
    end loop;
  else
    for v_a in
      select *
      from public.support_fee_assessments as a
      where a.property_id = p_property_id
        and a.remaining_due > 0
        and a.status is distinct from 'void'
        and a.status is distinct from 'corrected'
    loop
      perform public.support_fee_assessment_xact_lock(v_a.id);
    end loop;
  end if;

  select
    greatest(0, round(coalesce(p.debt, 0)::numeric, 2)),
    greatest(0, round(coalesce(p.overpayment, 0)::numeric, 2))
    into v_debt, v_over
  from public.properties as p
  where p.id = p_property_id
  for update;

  if not found then
    raise exception 'record_support_payment: property not found'
      using errcode = '22023';
  end if;

  select l.*
    into v_existing
  from public.support_fee_ledger as l
  where l.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.kind is distinct from 'payment'
       or v_existing.property_id is distinct from p_property_id
       or v_existing.amount is distinct from v_pay then
      raise exception 'record_support_payment: idempotency key conflict'
        using errcode = '22023';
    end if;

    return jsonb_build_object(
      'ledger_id', v_existing.id,
      'amount', v_existing.amount,
      'debt', v_existing.debt_after,
      'overpayment', v_existing.overpayment_after,
      'idempotent', true,
      'billing_year', p_billing_year
    );
  end if;

  if p_billing_year is not null then
    select coalesce(sum(round(a.remaining_due, 2)), 0)
      into v_year_due
    from public.support_fee_assessments as a
    where a.property_id = p_property_id
      and a.billing_year = p_billing_year
      and a.remaining_due > 0
      and a.status is distinct from 'void'
      and a.status is distinct from 'corrected';

    v_alloc_budget := least(v_pay, v_year_due);
    v_new_debt := greatest(0, round(v_debt - v_alloc_budget, 2));
    v_new_over := round(v_over + (v_pay - v_alloc_budget), 2);
  else
    -- Untargeted: FIFO across years (unchanged).
    v_alloc_budget := least(v_pay, v_debt);
    if v_pay <= v_debt then
      v_new_debt := round(v_debt - v_pay, 2);
      v_new_over := v_over;
    else
      v_new_debt := 0;
      v_new_over := round(v_over + (v_pay - v_debt), 2);
    end if;
  end if;

  begin
    insert into public.support_fee_ledger (
      property_id,
      kind,
      amount,
      period,
      note,
      recorded_by,
      debt_after,
      overpayment_after,
      idempotency_key,
      effective_at
    )
    values (
      p_property_id,
      'payment',
      v_pay,
      v_period,
      v_note,
      btrim(v_email),
      v_new_debt,
      v_new_over,
      p_idempotency_key,
      v_eff
    )
    returning id into v_ledger_id;
  exception
    when unique_violation then
      select l.* into v_existing
      from public.support_fee_ledger as l
      where l.idempotency_key = p_idempotency_key;
      return jsonb_build_object(
        'ledger_id', v_existing.id,
        'amount', v_existing.amount,
        'debt', v_existing.debt_after,
        'overpayment', v_existing.overpayment_after,
        'idempotent', true,
        'billing_year', p_billing_year
      );
  end;

  update public.properties
     set debt = v_new_debt,
         overpayment = v_new_over
   where id = p_property_id;

  v_left := v_alloc_budget;
  if p_billing_year is not null then
    for v_a in
      select *
      from public.support_fee_assessments as a
      where a.property_id = p_property_id
        and a.billing_year = p_billing_year
        and a.remaining_due > 0
        and a.status is distinct from 'void'
        and a.status is distinct from 'corrected'
      order by a.created_at
      for update
    loop
      exit when v_left <= 0;
      v_take := least(v_a.remaining_due, v_left);
      insert into public.support_fee_allocations (
        assessment_id, ledger_entry_id, amount, allocation_type, created_by_email
      ) values (
        v_a.id, v_ledger_id, v_take, 'payment', btrim(v_email)
      );
      update public.support_fee_assessments
         set remaining_due = round(remaining_due - v_take, 2),
             applied_payment_amount = round(applied_payment_amount + v_take, 2),
             status = case when remaining_due - v_take <= 0 then 'paid' else status end
       where id = v_a.id;
      v_touched := array_append(v_touched, v_a.id);
      v_left := round(v_left - v_take, 2);
    end loop;
  else
    for v_a in
      select *
      from public.support_fee_assessments as a
      where a.property_id = p_property_id
        and a.remaining_due > 0
        and a.status is distinct from 'void'
        and a.status is distinct from 'corrected'
      order by a.billing_year, a.created_at
      for update
    loop
      exit when v_left <= 0;
      v_take := least(v_a.remaining_due, v_left);
      insert into public.support_fee_allocations (
        assessment_id, ledger_entry_id, amount, allocation_type, created_by_email
      ) values (
        v_a.id, v_ledger_id, v_take, 'payment', btrim(v_email)
      );
      update public.support_fee_assessments
         set remaining_due = round(remaining_due - v_take, 2),
             applied_payment_amount = round(applied_payment_amount + v_take, 2),
             status = case when remaining_due - v_take <= 0 then 'paid' else status end
       where id = v_a.id;
      v_touched := array_append(v_touched, v_a.id);
      v_left := round(v_left - v_take, 2);
    end loop;
  end if;

  if p_billing_year is not null then
    v_fin := public.finalize_support_fee_assessment(p_property_id, p_billing_year);
  end if;

  -- Early discount for touched assessments (eligibility uses payment effective_at).
  for v_a in
    select *
    from public.support_fee_assessments as a
    where a.property_id = p_property_id
      and a.status is distinct from 'void'
      and a.status is distinct from 'corrected'
      and a.early_deadline_at is not null
      and (
        p_billing_year is null
        or a.billing_year = p_billing_year
        or a.id = any (v_touched)
      )
  loop
    v_disc := public.apply_support_fee_early_discount(v_a.id, v_eff);
  end loop;

  if p_waive_assessment_id is not null then
    if p_waive_idempotency_key is null then
      raise exception 'record_support_payment: waive idempotency key required'
        using errcode = '22023';
    end if;
    v_waive := public.waive_support_fee_late_increase(
      p_waive_assessment_id,
      p_waive_reason,
      p_waive_idempotency_key
    );
  end if;

  select
    greatest(0, round(coalesce(p.debt, 0)::numeric, 2)),
    greatest(0, round(coalesce(p.overpayment, 0)::numeric, 2))
    into v_new_debt, v_new_over
  from public.properties as p
  where p.id = p_property_id;

  return jsonb_build_object(
    'ledger_id', v_ledger_id,
    'amount', v_pay,
    'debt', v_new_debt,
    'overpayment', v_new_over,
    'idempotent', false,
    'effective_at', v_eff,
    'billing_year', p_billing_year,
    'allocated', v_alloc_budget,
    'finalize', v_fin,
    'waive', v_waive,
    'touched_assessments', to_jsonb(v_touched)
  );
end;
$fn$;

commit;
