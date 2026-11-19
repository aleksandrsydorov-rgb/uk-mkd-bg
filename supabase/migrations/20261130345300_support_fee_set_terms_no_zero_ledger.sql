-- Reinstall set_support_fee_assessment_terms without zero-amount ledger row.

begin;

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
      'applied', false, 'idempotent', true, 'reason', 'unchanged', 'assessment_id', v_a.id
    );
  end if;

  if v_mode = 'waive' and v_a.late_penalty_ledger_id is not null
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

  perform set_config('uk.support_fee_allow_policy_ops', '1', true);

  update public.support_fee_assessments
     set surcharge_mode = v_mode,
         individual_discount_percent = v_pct,
         terms_updated_at = v_as_of,
         terms_updated_by_email = coalesce(nullif(btrim(v_email), ''), 'system'),
         terms_reason = btrim(p_reason)
   where id = p_assessment_id;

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

commit;
