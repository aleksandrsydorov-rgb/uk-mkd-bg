-- When p_billing_year is set, allocate payment to that year's obligation only.
-- Older debt must not silently absorb via FIFO. Untargeted payments keep FIFO.
-- Also expose optional p_billing_year on record_support_payment (named arg from UI).

begin;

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

-- Optional year on the form RPC (named args from client). FIFO when null.
drop function if exists public.record_support_payment(
  bigint, numeric, text, uuid, timestamptz, uuid, text, uuid
);

create or replace function public.record_support_payment(
  p_property_id bigint,
  p_amount numeric,
  p_note text,
  p_idempotency_key uuid,
  p_effective_at timestamptz default null,
  p_waive_assessment_id uuid default null,
  p_waive_reason text default null,
  p_waive_idempotency_key uuid default null,
  p_billing_year integer default null
)
returns jsonb
language sql
security definer
set search_path to ''
as $$
  select public.record_support_payment_internal(
    p_property_id,
    p_amount,
    p_billing_year,
    p_note,
    p_idempotency_key,
    p_effective_at,
    p_waive_assessment_id,
    p_waive_reason,
    p_waive_idempotency_key
  );
$$;

revoke all on function public.record_support_payment(
  bigint, numeric, text, uuid, timestamptz, uuid, text, uuid, integer
) from public, anon;
grant execute on function public.record_support_payment(
  bigint, numeric, text, uuid, timestamptz, uuid, text, uuid, integer
) to authenticated, service_role;

-- Keep for_year wrapper in sync (still no waive).
create or replace function public.record_support_payment_for_year(
  p_property_id bigint,
  p_amount numeric,
  p_billing_year integer,
  p_note text,
  p_idempotency_key uuid,
  p_effective_at timestamptz default null
)
returns jsonb
language sql
security definer
set search_path to ''
as $$
  select public.record_support_payment_internal(
    p_property_id,
    p_amount,
    p_billing_year,
    p_note,
    p_idempotency_key,
    p_effective_at,
    null,
    null,
    null
  );
$$;

commit;
