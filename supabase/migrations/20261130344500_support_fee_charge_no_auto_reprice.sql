-- Support fee charge must NOT auto-reprice existing assessments when the tariff changes.
-- Restores D3 from phase_e2_3: charge creates new assessments only; existing rows keep
-- their amount / rate snapshot / tariff_version. Explicit reprice_support_fee_assessment_to_tariff
-- remains available for staff but is never called from charge paths.
-- Idempotent re-run for the same billing year skips existing charges (opening or regular).

begin;

create or replace function public.charge_support_fee(p_property_id bigint, p_period text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_email text;
  v_period text;
  v_year integer;
  v_fin jsonb;
  v_module_enabled boolean;
  v_opening boolean;
  v_assessment_id uuid;
  v_final numeric(12, 2);
  v_remaining numeric(12, 2);
  v_status text;
  v_tariff_version uuid;
  v_launch integer;
begin
  v_email := auth.email();
  if v_email is null or btrim(v_email) = '' then
    raise exception 'charge_support_fee: authentication required'
      using errcode = '42501';
  end if;

  if not public.can_manage_support_fees() then
    raise exception 'charge_support_fee: not allowed'
      using errcode = '42501';
  end if;

  select coalesce(bm.enabled, false) into v_module_enabled
  from public.building_modules as bm
  where bm.module_key = 'support_fee';
  if v_module_enabled is not true then
    raise exception 'Support fee module is disabled.';
  end if;

  v_period := btrim(coalesce(p_period, ''));
  if v_period !~ '^[0-9]{4}$' then
    raise exception 'charge_support_fee: period must be YYYY'
      using errcode = '22023';
  end if;

  v_year := v_period::integer;

  v_launch := public.complex_launch_year();
  if v_launch is not null and v_year <= v_launch then
    return jsonb_build_object(
      'applied', false,
      'idempotent', false,
      'reason', 'launch_year_blocks_charge',
      'launch_year', v_launch,
      'min_charge_year', v_launch + 1,
      'billing_year', v_year,
      'amount', 0,
      'ledger_id', null,
      'synthetic_payments', false
    );
  end if;

  select a.opening_import,
         a.id,
         a.final_amount,
         a.remaining_due,
         a.status,
         a.tariff_version_id
    into v_opening, v_assessment_id, v_final, v_remaining, v_status, v_tariff_version
  from public.support_fee_assessments as a
  where a.property_id = p_property_id
    and a.billing_year = v_year
    and lower(coalesce(a.status, 'open')) not in ('void', 'corrected')
  order by a.created_at desc
  limit 1;

  if found and coalesce(v_opening, false) then
    return jsonb_build_object(
      'applied', false,
      'idempotent', true,
      'reason', 'opening_import_blocks_charge',
      'opening_import', true,
      'assessment_id', v_assessment_id,
      'final_amount', v_final,
      'remaining_due', v_remaining,
      'amount', coalesce(v_final, 0),
      'ledger_id', null,
      'synthetic_payments', false
    );
  end if;

  -- D3: existing charge for the period is immutable on charge/re-run.
  -- Tariff changes affect only NEW assessments; never auto-reprice here.
  if found then
    return jsonb_build_object(
      'applied', false,
      'idempotent', true,
      'repriced', false,
      'reason', 'assessment_exists_no_auto_reprice',
      'assessment_id', v_assessment_id,
      'status', v_status,
      'final_amount', v_final,
      'remaining_due', v_remaining,
      'amount', coalesce(v_final, 0),
      'ledger_id', null,
      'tariff_version_id', v_tariff_version
    );
  end if;

  v_fin := public.finalize_support_fee_assessment(p_property_id, v_year);

  if coalesce((v_fin->>'applied')::boolean, false) then
    return v_fin || jsonb_build_object(
      'ledger_id', (
        select a.charge_ledger_id
        from public.support_fee_assessments as a
        where a.id = (v_fin->>'assessment_id')::uuid
      ),
      'amount', (v_fin->>'final_amount')::numeric
    );
  end if;

  if coalesce((v_fin->>'idempotent')::boolean, false)
     or v_fin->>'reason' in (
       'charge_already_exists',
       'early_window_not_qualified',
       'zero_base',
       'opening_import_blocks_charge',
       'launch_year_blocks_charge',
       'assessment_exists_no_auto_reprice'
     ) then
    return v_fin || jsonb_build_object(
      'amount', coalesce((v_fin->>'final_amount')::numeric, (v_fin->>'amount')::numeric, 0),
      'ledger_id', null
    );
  end if;

  return v_fin;
end;
$function$;

comment on function public.charge_support_fee(bigint, text) is
  'Charge/finalize support fee for one apartment+year. Does not auto-reprice existing assessments (D3).';

-- Bulk path already tallies repriced from per-apartment JSON; after this change repriced stays 0.
-- Keep reason list including assessment_exists_no_auto_reprice as skipped_existing.
create or replace function public.charge_support_fee_bulk(p_period text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_email text := auth.email();
  v_period text;
  v_year integer;
  v_id bigint;
  v_res jsonb;
  v_total int := 0;
  v_created int := 0;
  v_skipped int := 0;
  v_repriced int := 0;
  v_not int := 0;
  v_module_enabled boolean;
  v_launch integer;
begin
  if v_email is null or btrim(v_email) = '' then
    raise exception 'charge_support_fee_bulk: authentication required' using errcode = '42501';
  end if;
  if not public.can_manage_support_fees() then
    raise exception 'charge_support_fee_bulk: not allowed' using errcode = '42501';
  end if;

  select coalesce(bm.enabled, false) into v_module_enabled
  from public.building_modules as bm
  where bm.module_key = 'support_fee';
  if v_module_enabled is not true then
    raise exception 'Support fee module is disabled.';
  end if;

  v_period := btrim(coalesce(p_period, ''));
  if v_period !~ '^[0-9]{4}$' then
    raise exception 'charge_support_fee_bulk: period must be YYYY' using errcode = '22023';
  end if;

  v_year := v_period::integer;
  v_launch := public.complex_launch_year();
  if v_launch is not null and v_year <= v_launch then
    return jsonb_build_object(
      'total', 0,
      'created', 0,
      'skipped_existing', 0,
      'repriced', 0,
      'not_applied', 0,
      'period', v_period,
      'applied', false,
      'reason', 'launch_year_blocks_charge',
      'launch_year', v_launch,
      'min_charge_year', v_launch + 1
    );
  end if;

  perform 1 from public.resolve_support_tariff_for_year(v_year);

  for v_id in
    select p.id from public.properties as p order by p.id
  loop
    perform 1 from public.properties as p where p.id = v_id for update;
  end loop;

  for v_id in
    select p.id from public.properties as p order by p.id
  loop
    v_total := v_total + 1;
    begin
      v_res := public.charge_support_fee(v_id, v_period);
    exception
      when unique_violation then
        v_skipped := v_skipped + 1;
        continue;
    end;

    if coalesce((v_res->>'repriced')::boolean, false) then
      -- Should not occur from charge_support_fee after D3 restore; keep counter for safety.
      v_repriced := v_repriced + 1;
    elsif coalesce((v_res->>'applied')::boolean, false) then
      v_created := v_created + 1;
    elsif coalesce((v_res->>'idempotent')::boolean, false)
       or v_res->>'reason' in (
         'charge_already_exists',
         'same_tariff',
         'assessment_exists_no_auto_reprice',
         'opening_import_blocks_charge'
       ) then
      v_skipped := v_skipped + 1;
    else
      v_not := v_not + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'total', v_total,
    'created', v_created,
    'skipped_existing', v_skipped,
    'repriced', v_repriced,
    'not_applied', v_not,
    'period', v_period
  );
end;
$function$;

comment on function public.charge_support_fee_bulk(text) is
  'Bulk support-fee charge for a year. Skips existing assessments; never auto-reprices (D3).';

revoke all on function public.charge_support_fee(bigint, text) from public;
revoke all on function public.charge_support_fee(bigint, text) from anon;
grant execute on function public.charge_support_fee(bigint, text) to authenticated;
grant execute on function public.charge_support_fee(bigint, text) to service_role;

revoke all on function public.charge_support_fee_bulk(text) from public;
revoke all on function public.charge_support_fee_bulk(text) from anon;
grant execute on function public.charge_support_fee_bulk(text) to authenticated;
grant execute on function public.charge_support_fee_bulk(text) to service_role;

commit;
