-- Payment effective_at window: Sofia today .. today-3 inclusive.
-- Quote RPC: year obligation breakdown by receipt date (read-only).
-- Does not rewrite historical payments.

begin;

create or replace function public.support_fee_sofia_calendar_date(p_ts timestamptz)
returns date
language sql
stable
set search_path to ''
as $$
  select (timezone('Europe/Sofia', p_ts))::date;
$$;

comment on function public.support_fee_sofia_calendar_date(timestamptz) is
  'Calendar date in Europe/Sofia for support-fee payment windows.';

revoke all on function public.support_fee_sofia_calendar_date(timestamptz) from public, anon;
grant execute on function public.support_fee_sofia_calendar_date(timestamptz)
  to authenticated, service_role;

create or replace function public.support_fee_assert_payment_effective_at(p_effective_at timestamptz)
returns timestamptz
language plpgsql
stable
set search_path to ''
as $fn$
declare
  v_now timestamptz := public.support_fee_clock_now();
  v_today date;
  v_day date;
  v_min date;
begin
  if p_effective_at is null then
    raise exception 'record_support_payment: effective_at required'
      using errcode = '22023';
  end if;

  v_today := public.support_fee_sofia_calendar_date(v_now);
  v_day := public.support_fee_sofia_calendar_date(p_effective_at);
  v_min := v_today - 3;

  if v_day > v_today then
    raise exception 'record_support_payment: effective_at in the future'
      using errcode = '22023',
            detail = format('day=%s today=%s', v_day, v_today);
  end if;

  if v_day < v_min then
    raise exception 'record_support_payment: effective_at older than 3 calendar days'
      using errcode = '22023',
            detail = format('day=%s allowed=%s..%s', v_day, v_min, v_today);
  end if;

  return p_effective_at;
end;
$fn$;

comment on function public.support_fee_assert_payment_effective_at(timestamptz) is
  'Rejects payment effective_at outside Sofia today..today-3. Re-checked at save (incl. midnight).';

revoke all on function public.support_fee_assert_payment_effective_at(timestamptz) from public, anon;
grant execute on function public.support_fee_assert_payment_effective_at(timestamptz)
  to authenticated, service_role;

-- Read-only quote for pay form (no ledger writes).
create or replace function public.quote_support_fee_year_payment(
  p_property_id bigint,
  p_billing_year integer,
  p_effective_at timestamptz default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_eff timestamptz := coalesce(p_effective_at, public.support_fee_clock_now());
  v_a public.support_fee_assessments;
  v_paid numeric;
  v_covered numeric;
  v_ind numeric;
  v_base numeric;
  v_early_amt numeric;
  v_disc_pct numeric := 0;
  v_disc_amt numeric := 0;
  v_disc_basis text := 'none';
  v_sur_pct numeric := 0;
  v_sur_amt numeric := 0;
  v_sur_basis text := 'none';
  v_obligation numeric;
  v_amount_due numeric;
  v_other numeric := 0;
  v_early_ok boolean := false;
  v_fp text;
begin
  if not public.can_manage_support_fees() then
    raise exception 'quote_support_fee_year_payment: not allowed'
      using errcode = '42501';
  end if;

  if p_property_id is null or p_billing_year is null then
    raise exception 'quote_support_fee_year_payment: property and year required'
      using errcode = '22023';
  end if;

  select * into v_a
  from public.support_fee_assessments as a
  where a.property_id = p_property_id
    and a.billing_year = p_billing_year
    and a.status is distinct from 'void'
    and a.status is distinct from 'corrected'
  order by a.created_at desc
  limit 1;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'reason', 'no_assessment',
      'property_id', p_property_id,
      'billing_year', p_billing_year
    );
  end if;

  v_base := round(coalesce(v_a.base_amount, 0), 2);
  v_paid := round(coalesce(v_a.applied_payment_amount, 0), 2);
  v_early_amt := round(coalesce(v_a.early_amount, v_base), 2);
  v_ind := coalesce(v_a.individual_discount_percent, 0);
  v_sur_pct := coalesce(v_a.increase_percent, 0);

  if v_a.early_deadline_at is not null then
    v_covered := public.support_fee_allocated_toward_early(v_a.id, v_a.early_deadline_at);
  else
    v_covered := 0;
  end if;

  if v_ind > 0 then
    v_disc_basis := 'individual';
    v_disc_pct := v_ind;
    v_disc_amt := round(v_base * v_ind / 100.0, 2);
  elsif v_a.early_discount_ledger_id is not null
     or public.support_fee_legacy_baked_early(v_a) then
    v_disc_basis := 'policy_applied';
    v_disc_pct := coalesce(v_a.discount_percent, 0);
    v_disc_amt := greatest(0, round(v_base - coalesce(v_a.early_amount, v_base), 2));
  elsif v_a.early_deadline_at is not null
     and coalesce(v_a.discount_percent, 0) > 0
     and v_eff <= v_a.early_deadline_at then
    v_early_ok := true;
    v_disc_basis := 'policy_eligible';
    v_disc_pct := coalesce(v_a.discount_percent, 0);
    v_disc_amt := round(v_base * v_disc_pct / 100.0, 2);
  end if;

  if coalesce(nullif(btrim(v_a.surcharge_mode), ''), 'policy') = 'waive' then
    v_sur_basis := 'waived';
    v_sur_amt := 0;
  elsif v_a.late_penalty_ledger_id is not null and v_a.penalty_waived_at is null then
    v_sur_basis := 'applied';
    v_sur_amt := round(
      greatest(
        0,
        coalesce(v_a.final_amount, v_base)
          - v_base
          + case when v_ind > 0 then round(v_base * v_ind / 100.0, 2) else 0 end
      ),
      2
    );
  elsif v_eff >= public.support_fee_year_start(v_a.billing_year)
     and v_sur_pct > 0
     and not v_early_ok
     and v_a.early_discount_ledger_id is null then
    -- Receipt on/after year start: surcharge conditions apply (display only until cron).
    v_sur_basis := 'policy_eligible';
    v_sur_amt := round(
      greatest(0, v_base - public.support_fee_net_payments_on_assessment(v_a.id, v_eff))
        * v_sur_pct / 100.0,
      2
    );
  end if;

  if v_early_ok then
    v_obligation := v_early_amt;
    v_amount_due := greatest(0, round(v_early_amt - v_covered, 2));
  else
    v_obligation := round(v_base - v_disc_amt + v_sur_amt, 2);
    if v_sur_basis = 'policy_eligible' then
      -- Full settlement before late posts: clear principal; projected surcharge shown separately.
      v_amount_due := round(coalesce(v_a.remaining_due, 0), 2);
      v_obligation := round(v_base - v_disc_amt + v_sur_amt, 2);
    else
      v_amount_due := round(coalesce(v_a.remaining_due, 0), 2);
    end if;
  end if;

  select coalesce(sum(round(a.remaining_due, 2)), 0)
    into v_other
  from public.support_fee_assessments as a
  where a.property_id = p_property_id
    and a.billing_year is distinct from p_billing_year
    and a.remaining_due > 0
    and a.status is distinct from 'void'
    and a.status is distinct from 'corrected';

  v_fp := md5(
    concat_ws(
      '|',
      v_a.id::text,
      round(coalesce(v_a.remaining_due, 0), 2)::text,
      coalesce(v_a.early_discount_ledger_id::text, ''),
      coalesce(v_a.late_penalty_ledger_id::text, ''),
      coalesce(v_a.individual_discount_percent, 0)::text,
      coalesce(v_a.surcharge_mode, 'policy'),
      v_amount_due::text,
      v_disc_basis,
      v_sur_basis,
      public.support_fee_sofia_calendar_date(v_eff)::text
    )
  );

  return jsonb_build_object(
    'ok', true,
    'assessment_id', v_a.id,
    'property_id', p_property_id,
    'billing_year', p_billing_year,
    'effective_at', v_eff,
    'effective_date', public.support_fee_sofia_calendar_date(v_eff),
    'base_amount', v_base,
    'discount_basis', v_disc_basis,
    'discount_percent', v_disc_pct,
    'discount_amount', v_disc_amt,
    'surcharge_basis', v_sur_basis,
    'surcharge_percent', v_sur_pct,
    'surcharge_amount', v_sur_amt,
    'obligation', v_obligation,
    'paid', v_paid,
    'covered_toward_early', v_covered,
    'early_amount', v_early_amt,
    'early_eligible', v_early_ok,
    'amount_due', v_amount_due,
    'remaining_due', round(coalesce(v_a.remaining_due, 0), 2),
    'other_years_outstanding', round(v_other, 2),
    'fingerprint', v_fp,
    'terms_unlocked', public.support_fee_individual_terms_unlocked(
      v_a.billing_year, public.support_fee_clock_now()
    )
  );
end;
$fn$;

revoke all on function public.quote_support_fee_year_payment(bigint, integer, timestamptz)
  from public, anon;
grant execute on function public.quote_support_fee_year_payment(bigint, integer, timestamptz)
  to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.record_support_payment_internal(p_property_id bigint, p_amount numeric, p_billing_year integer, p_note text, p_idempotency_key uuid, p_effective_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_waive_assessment_id uuid DEFAULT NULL::uuid, p_waive_reason text DEFAULT NULL::text, p_waive_idempotency_key uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
as $sfpay$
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
  v_eff := public.support_fee_assert_payment_effective_at(v_eff);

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
$sfpay$;

commit;
