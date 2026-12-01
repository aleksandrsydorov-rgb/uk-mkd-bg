-- Admin terms mode: policy vs admin (manual discount OR surcharge), outside annual policy.

begin;

alter table public.support_fee_assessments
  add column if not exists individual_surcharge_percent numeric(5, 2) not null default 0,
  add column if not exists individual_surcharge_ledger_id bigint null
    references public.support_fee_ledger (id);

alter table public.support_fee_assessments
  drop constraint if exists support_fee_assessments_surcharge_mode_chk;
alter table public.support_fee_assessments
  add constraint support_fee_assessments_surcharge_mode_chk
  check (surcharge_mode in ('policy', 'waive', 'admin'));

alter table public.support_fee_assessments
  drop constraint if exists support_fee_assessments_individual_surcharge_chk;
alter table public.support_fee_assessments
  add constraint support_fee_assessments_individual_surcharge_chk
  check (individual_surcharge_percent in (0, 5, 10));

alter table public.support_fee_assessments
  drop constraint if exists support_fee_assessments_admin_terms_xor_chk;
alter table public.support_fee_assessments
  add constraint support_fee_assessments_admin_terms_xor_chk
  check (
    not (
      coalesce(individual_discount_percent, 0) > 0
      and coalesce(individual_surcharge_percent, 0) > 0
    )
  );

alter table public.support_fee_assessment_terms_history
  add column if not exists old_individual_surcharge_percent numeric(5, 2),
  add column if not exists new_individual_surcharge_percent numeric(5, 2);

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
        'individual_surcharge'::text,
        'individual_surcharge_reversal'::text,
        'terms_change'::text
      ]
    )
  );

alter table public.support_fee_assessments
  drop constraint if exists support_fee_assessments_pricing_rule_check;
alter table public.support_fee_assessments
  add constraint support_fee_assessments_pricing_rule_check
  check (pricing_rule = any (array[
    'early_full_payment'::text,
    'late'::text,
    'standard'::text,
    'individual_discount'::text,
    'individual_surcharge'::text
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
      'individual_surcharge_applied'::text,
      'surcharge_waived_by_terms'::text
    ])
  );

create or replace function public.apply_support_fee_individual_surcharge_delta(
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
  v_disc numeric := 0;
  v_abs_delta numeric;
begin
  select * into v_a from public.support_fee_assessments where id = p_assessment_id for update;
  if not found then
    return jsonb_build_object('applied', false, 'reason', 'not_found');
  end if;

  v_base := round(coalesce(v_a.base_amount, 0), 2);
  v_target := round(v_base * greatest(0, coalesce(p_target_percent, 0)) / 100.0, 2);

  select coalesce(round(sum(
    case when l.kind = 'individual_surcharge' then l.amount
         when l.kind = 'individual_surcharge_reversal' then -l.amount
         else 0 end
  )::numeric, 2), 0)
    into v_current
  from public.support_fee_ledger l
  where l.property_id = v_a.property_id
    and l.period = v_a.billing_year::text
    and l.kind in ('individual_surcharge', 'individual_surcharge_reversal');

  v_delta := round(v_target - coalesce(v_current, 0), 2);
  if abs(v_delta) < 0.005 then
    return jsonb_build_object(
      'applied', false, 'reason', 'no_delta', 'idempotent', true, 'target', v_target
    );
  end if;

  select greatest(0, round(coalesce(debt, 0), 2)), greatest(0, round(coalesce(overpayment, 0), 2))
    into v_debt, v_over
  from public.properties where id = v_a.property_id for update;

  v_abs_delta := abs(v_delta);
  if v_delta > 0 then
    v_kind := 'individual_surcharge';
    if v_over >= v_abs_delta then
      v_new_over := round(v_over - v_abs_delta, 2);
      v_new_debt := v_debt;
    else
      v_new_over := 0;
      v_new_debt := round(v_debt + (v_abs_delta - v_over), 2);
    end if;
  else
    v_kind := 'individual_surcharge_reversal';
    if v_abs_delta <= v_debt then
      v_new_debt := round(v_debt - v_abs_delta, 2);
      v_new_over := v_over;
    else
      v_new_debt := 0;
      v_new_over := round(v_over + (v_abs_delta - v_debt), 2);
    end if;
  end if;

  insert into public.support_fee_ledger (
    property_id, kind, amount, period, note, recorded_by,
    debt_after, overpayment_after, effective_at
  ) values (
    v_a.property_id,
    v_kind,
    v_abs_delta,
    v_a.billing_year::text,
    format('Индивидуальная надбавка %s%% (цель %s €). %s',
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

  if coalesce(v_a.individual_discount_percent, 0) > 0 then
    v_disc := round(v_base * v_a.individual_discount_percent / 100.0, 2);
  elsif v_a.early_discount_ledger_id is not null then
    v_disc := greatest(0, round(v_base - coalesce(v_a.early_amount, v_base), 2));
  end if;

  update public.support_fee_assessments
     set remaining_due = case
           when v_kind = 'individual_surcharge'
             then round(coalesce(remaining_due, 0) + v_abs_delta, 2)
           else greatest(0, round(coalesce(remaining_due, 0) - v_abs_delta, 2))
         end,
         final_amount = round(v_base + v_target - v_disc, 2),
         individual_surcharge_percent = coalesce(p_target_percent, 0),
         individual_surcharge_ledger_id = v_ledger_id,
         late_penalty_ledger_id = case
           when coalesce(p_target_percent, 0) > 0 then null
           else late_penalty_ledger_id
         end,
         pricing_rule = case
           when coalesce(p_target_percent, 0) > 0 then 'individual_surcharge'
           when coalesce(individual_discount_percent, 0) > 0 then 'individual_discount'
           when late_penalty_ledger_id is not null then 'late'
           else 'standard'
         end,
         pricing_reason_code = case
           when coalesce(p_target_percent, 0) > 0 then 'individual_surcharge_applied'
           when coalesce(individual_discount_percent, 0) > 0 then 'individual_discount_applied'
           else pricing_reason_code
         end,
         status = case
           when (
             case
               when v_kind = 'individual_surcharge'
                 then round(coalesce(remaining_due, 0) + v_abs_delta, 2)
               else greatest(0, round(coalesce(remaining_due, 0) - v_abs_delta, 2))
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
    'target_surcharge', v_target,
    'previous_surcharge', v_current
  );
end;
$fn$;

revoke all on function public.apply_support_fee_individual_surcharge_delta(uuid, numeric, text, timestamptz)
  from public, anon;
grant execute on function public.apply_support_fee_individual_surcharge_delta(uuid, numeric, text, timestamptz)
  to authenticated, service_role;

drop function if exists public.set_support_fee_assessment_terms(uuid, text, numeric, text, uuid);
drop function if exists public.set_support_fee_assessment_terms_locked(uuid, text, numeric, text, uuid);
drop function if exists public.set_support_fee_assessment_terms(uuid, text, numeric, text, uuid, numeric);
drop function if exists public.set_support_fee_assessment_terms_locked(uuid, text, numeric, text, uuid, numeric);

create or replace function public.set_support_fee_assessment_terms_locked(
  p_assessment_id uuid,
  p_surcharge_mode text,
  p_individual_discount_percent numeric,
  p_reason text,
  p_idempotency_key uuid default null,
  p_individual_surcharge_percent numeric default 0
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
  v_sur_pct numeric := coalesce(p_individual_surcharge_percent, 0);
  v_old_mode text;
  v_old_pct numeric;
  v_old_sur numeric;
  v_ledger_ids jsonb := '[]'::jsonb;
  v_disc jsonb;
  v_sur jsonb;
  v_waive jsonb;
  v_hist_id bigint;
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

  if v_mode = 'waive' then
    v_mode := 'admin';
    v_pct := 0;
    v_sur_pct := 0;
  end if;

  if v_mode not in ('policy', 'admin') then
    raise exception 'set_support_fee_assessment_terms: invalid surcharge_mode';
  end if;
  if v_pct not in (0, 5, 10) then
    raise exception 'set_support_fee_assessment_terms: discount must be 0, 5 or 10';
  end if;
  if v_sur_pct not in (0, 5, 10) then
    raise exception 'set_support_fee_assessment_terms: surcharge must be 0, 5 or 10';
  end if;
  if v_mode = 'policy' and (v_pct > 0 or v_sur_pct > 0) then
    raise exception 'set_support_fee_assessment_terms: policy mode forbids admin adjustments';
  end if;
  if v_pct > 0 and v_sur_pct > 0 then
    raise exception 'set_support_fee_assessment_terms: discount and surcharge are mutually exclusive';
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
  if v_old_mode = 'waive' then
    v_old_mode := 'admin';
  end if;
  v_old_pct := coalesce(v_a.individual_discount_percent, 0);
  v_old_sur := coalesce(v_a.individual_surcharge_percent, 0);

  if v_old_mode = v_mode and v_old_pct = v_pct and v_old_sur = v_sur_pct then
    return jsonb_build_object(
      'applied', false, 'idempotent', true, 'reason', 'unchanged', 'assessment_id', v_a.id
    );
  end if;

  if v_mode = 'admin'
     and v_a.late_penalty_ledger_id is not null
     and v_a.penalty_waive_ledger_id is null then
    v_waive := public.waive_support_fee_late_increase(
      p_assessment_id, p_reason, coalesce(p_idempotency_key, gen_random_uuid())
    );
    v_ledger_ids := v_ledger_ids || jsonb_build_array(v_waive);
  end if;

  if v_pct is distinct from v_old_pct or v_pct > 0 then
    v_disc := public.apply_support_fee_individual_discount_delta(
      p_assessment_id, v_pct, p_reason, v_as_of
    );
    v_ledger_ids := v_ledger_ids || jsonb_build_array(v_disc);
  end if;

  if v_sur_pct is distinct from v_old_sur or v_sur_pct > 0 then
    v_sur := public.apply_support_fee_individual_surcharge_delta(
      p_assessment_id, v_sur_pct, p_reason, v_as_of
    );
    v_ledger_ids := v_ledger_ids || jsonb_build_array(v_sur);
  end if;

  perform set_config('uk.support_fee_allow_policy_ops', '1', true);

  update public.support_fee_assessments
     set surcharge_mode = v_mode,
         individual_discount_percent = v_pct,
         individual_surcharge_percent = v_sur_pct,
         terms_updated_at = v_as_of,
         terms_updated_by_email = coalesce(nullif(btrim(v_email), ''), 'system'),
         terms_reason = btrim(p_reason)
   where id = p_assessment_id;

  insert into public.support_fee_assessment_terms_history (
    assessment_id, property_id, billing_year, changed_at, changed_by_email, reason,
    old_surcharge_mode, new_surcharge_mode,
    old_individual_discount_percent, new_individual_discount_percent,
    old_individual_surcharge_percent, new_individual_surcharge_percent,
    ledger_ids
  )
  select
    a.id, a.property_id, a.billing_year, v_as_of,
    coalesce(nullif(btrim(v_email), ''), 'system'),
    btrim(p_reason),
    v_old_mode, v_mode, v_old_pct, v_pct, v_old_sur, v_sur_pct, v_ledger_ids
  from public.support_fee_assessments a
  where a.id = p_assessment_id
  returning id into v_hist_id;

  return jsonb_build_object(
    'applied', true,
    'assessment_id', p_assessment_id,
    'surcharge_mode', v_mode,
    'individual_discount_percent', v_pct,
    'individual_surcharge_percent', v_sur_pct,
    'history_id', v_hist_id,
    'ledger_ids', v_ledger_ids,
    'as_of', v_as_of
  );
end;
$fn$;

create or replace function public.set_support_fee_assessment_terms(
  p_assessment_id uuid,
  p_surcharge_mode text,
  p_individual_discount_percent numeric,
  p_reason text,
  p_idempotency_key uuid default null,
  p_individual_surcharge_percent numeric default 0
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
    p_idempotency_key,
    p_individual_surcharge_percent
  );
end;
$fn$;

revoke all on function public.set_support_fee_assessment_terms(uuid, text, numeric, text, uuid, numeric)
  from public, anon;
grant execute on function public.set_support_fee_assessment_terms(uuid, text, numeric, text, uuid, numeric)
  to authenticated, service_role;

revoke all on function public.set_support_fee_assessment_terms_locked(uuid, text, numeric, text, uuid, numeric)
  from public, anon;
grant execute on function public.set_support_fee_assessment_terms_locked(uuid, text, numeric, text, uuid, numeric)
  to authenticated, service_role;

-- Gate annual early/late when admin terms are active (patch installed bodies).
-- Normalize CR so Windows CRLF checkouts still match LF bodies from pg_get_functiondef.
do $patch$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := replace(
    pg_get_functiondef('public.apply_support_fee_early_discount(uuid,timestamptz)'::regprocedure),
    E'\r',
    ''
  );
  if position('admin_terms_active' in v_def) = 0 then
    v_old := replace(
      $old$if coalesce(v_a.individual_discount_percent, 0) > 0 then
    return jsonb_build_object('applied', false, 'reason', 'individual_discount_active');
  end if;$old$,
      E'\r',
      ''
    );
    v_new := replace(
      $new$if coalesce(nullif(btrim(v_a.surcharge_mode), ''), 'policy') in ('admin', 'waive') then
    return jsonb_build_object('applied', false, 'reason', 'admin_terms_active', 'idempotent', true);
  end if;
  if coalesce(v_a.individual_discount_percent, 0) > 0 then
    return jsonb_build_object('applied', false, 'reason', 'individual_discount_active');
  end if;
  if coalesce(v_a.individual_surcharge_percent, 0) > 0 then
    return jsonb_build_object('applied', false, 'reason', 'admin_surcharge_active');
  end if;$new$,
      E'\r',
      ''
    );
    v_def := replace(v_def, v_old, v_new);
    if position('admin_terms_active' in v_def) = 0 then
      raise exception 'support_fee admin terms: failed to patch apply_support_fee_early_discount';
    end if;
    execute v_def;
  end if;

  v_def := replace(
    pg_get_functiondef('public.apply_support_fee_late_penalty(uuid,timestamptz)'::regprocedure),
    E'\r',
    ''
  );
  if position('admin_terms_active' in v_def) = 0 then
    v_old := replace(
      $old$if v_mode = 'waive' then
    return jsonb_build_object('applied', false, 'reason', 'surcharge_waived_by_terms', 'idempotent', true);
  end if;$old$,
      E'\r',
      ''
    );
    v_new := replace(
      $new$if v_mode in ('waive', 'admin') then
    return jsonb_build_object('applied', false, 'reason', 'admin_terms_active', 'idempotent', true);
  end if;
  if coalesce(v_a.individual_surcharge_percent, 0) > 0 then
    return jsonb_build_object('applied', false, 'reason', 'admin_surcharge_active', 'idempotent', true);
  end if;$new$,
      E'\r',
      ''
    );
    v_def := replace(v_def, v_old, v_new);
    if position('admin_terms_active' in v_def) = 0 then
      raise exception 'support_fee admin terms: failed to patch apply_support_fee_late_penalty';
    end if;
    execute v_def;
  end if;
end;
$patch$;

-- Quote: respect admin mode + individual surcharge.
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
  v_ind_sur numeric;
  v_mode text;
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
  v_ind_sur := coalesce(v_a.individual_surcharge_percent, 0);
  v_mode := coalesce(nullif(btrim(v_a.surcharge_mode), ''), 'policy');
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
  elsif v_mode not in ('admin', 'waive')
     and (
       v_a.early_discount_ledger_id is not null
       or public.support_fee_legacy_baked_early(v_a)
     ) then
    v_disc_basis := 'policy_applied';
    v_disc_pct := coalesce(v_a.discount_percent, 0);
    v_disc_amt := greatest(0, round(v_base - coalesce(v_a.early_amount, v_base), 2));
  elsif v_mode not in ('admin', 'waive')
     and v_a.early_deadline_at is not null
     and coalesce(v_a.discount_percent, 0) > 0
     and v_eff <= v_a.early_deadline_at then
    v_early_ok := true;
    v_disc_basis := 'policy_eligible';
    v_disc_pct := coalesce(v_a.discount_percent, 0);
    v_disc_amt := round(v_base * v_disc_pct / 100.0, 2);
  end if;

  if v_ind_sur > 0 then
    v_sur_basis := 'individual';
    v_sur_pct := v_ind_sur;
    v_sur_amt := round(v_base * v_ind_sur / 100.0, 2);
  elsif v_mode in ('waive', 'admin') then
    v_sur_basis := 'waived';
    v_sur_amt := 0;
    v_sur_pct := coalesce(v_a.increase_percent, 0);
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
    v_amount_due := round(coalesce(v_a.remaining_due, 0), 2);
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
      coalesce(v_a.individual_surcharge_percent, 0)::text,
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
    'terms_mode', case when v_mode in ('admin', 'waive') then 'admin' else 'policy' end,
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

commit;
