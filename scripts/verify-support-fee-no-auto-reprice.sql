-- Support-fee charge D3 verification on :3078 (ROLLBACK — no lasting writes).
-- Does not send email. Does not leave charges/payments.

\set ON_ERROR_STOP on

begin;

select set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
select set_config('request.jwt.claim.email', 'admin@e2e.local', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

do $$
declare
  v_pid bigint;
  v_area numeric;
  v_year int := 2027;
  v_rate_a numeric;
  v_rate_b numeric;
  v_version_a uuid;
  v_version_b uuid;
  v_res1 jsonb;
  v_res2 jsonb;
  v_res3 jsonb;
  v_bulk jsonb;
  v_final1 numeric;
  v_final2 numeric;
  v_snap1 numeric;
  v_snap2 numeric;
  v_tv1 uuid;
  v_tv2 uuid;
  v_expected numeric;
  v_assess_count_before int;
  v_assess_count_after int;
  v_props int;
begin
  select count(*) into v_props from public.properties;
  if v_props <> 115 then
    raise exception 'expected 115 properties, got %', v_props;
  end if;

  select p.id, p.area_sqm into v_pid, v_area
  from public.properties as p
  order by p.id
  limit 1;

  if v_pid is null then
    raise exception 'no property';
  end if;

  select r.rate, r.tariff_version_id into v_rate_a, v_version_a
  from public.resolve_support_tariff_for_year(v_year) as r;

  if v_rate_a is null or v_version_a is null then
    raise exception 'no support tariff for %', v_year;
  end if;

  select count(*) into v_assess_count_before
  from public.support_fee_assessments
  where billing_year = v_year
    and lower(coalesce(status, 'open')) not in ('void', 'corrected');

  -- 1) Charge at tariff A
  v_res1 := public.charge_support_fee(v_pid, v_year::text);
  if coalesce((v_res1->>'applied')::boolean, false) is not true then
    raise exception 'step1 charge failed: %', v_res1;
  end if;

  select a.final_amount, a.rate_eur_per_sqm_year_snapshot, a.tariff_version_id
    into v_final1, v_snap1, v_tv1
  from public.support_fee_assessments as a
  where a.property_id = v_pid
    and a.billing_year = v_year
    and lower(coalesce(a.status, 'open')) not in ('void', 'corrected')
  order by a.created_at desc
  limit 1;

  v_expected := round(coalesce(v_area, 0) * v_rate_a, 2);
  if v_final1 is distinct from v_expected then
    raise exception 'step1 amount mismatch: got % expected % (area % rate %)', v_final1, v_expected, v_area, v_rate_a;
  end if;
  if v_snap1 is distinct from v_rate_a then
    raise exception 'step1 snapshot mismatch';
  end if;

  -- 2) Publish tariff B for billing year (new version valid_from = Jan 1 of year).
  --    Rolled back with the transaction. Rate items are append-only.
  v_rate_b := round(v_rate_a + 1.00, 4);
  insert into public.tariff_versions (
    tariff_id, valid_from, status, basis_type, basis_note,
    idempotency_key, payload_fingerprint
  )
  select
    c.id,
    make_date(v_year, 1, 1),
    'published',
    'other',
    'verify D3 no auto-reprice (rollback)',
    gen_random_uuid(),
    'verify-d3-' || v_year::text || '-' || v_rate_b::text
  from public.tariff_catalog as c
  where c.tariff_key = 'support_fee' and c.active is true
  returning id into v_version_b;

  insert into public.tariff_rate_items (version_id, component_key, subject_kind, rate)
  values
    (v_version_b, 'base', 'natural', v_rate_b),
    (v_version_b, 'base', 'legal', v_rate_b);

  select r.rate, r.tariff_version_id into v_rate_b, v_version_b
  from public.resolve_support_tariff_for_year(v_year) as r;

  if v_rate_b is not distinct from v_rate_a then
    raise exception 'step2 tariff did not change for test (still %)', v_rate_b;
  end if;
  if v_version_b is not distinct from v_version_a then
    raise exception 'step2 tariff version did not change';
  end if;

  -- 3) Re-run charge for same property/year — must skip, no reprice
  v_res2 := public.charge_support_fee(v_pid, v_year::text);
  if coalesce((v_res2->>'applied')::boolean, false) then
    raise exception 'step3 unexpectedly applied: %', v_res2;
  end if;
  if coalesce((v_res2->>'repriced')::boolean, false) then
    raise exception 'step3 unexpectedly repriced: %', v_res2;
  end if;
  if coalesce((v_res2->>'idempotent')::boolean, false) is not true then
    raise exception 'step3 not idempotent: %', v_res2;
  end if;
  if v_res2->>'reason' is distinct from 'assessment_exists_no_auto_reprice' then
    raise exception 'step3 wrong reason: %', v_res2;
  end if;

  select a.final_amount, a.rate_eur_per_sqm_year_snapshot, a.tariff_version_id
    into v_final2, v_snap2, v_tv2
  from public.support_fee_assessments as a
  where a.property_id = v_pid
    and a.billing_year = v_year
    and lower(coalesce(a.status, 'open')) not in ('void', 'corrected')
  order by a.created_at desc
  limit 1;

  if v_final2 is distinct from v_final1 then
    raise exception 'step3 final_amount changed after tariff B: % -> %', v_final1, v_final2;
  end if;
  if v_snap2 is distinct from v_snap1 then
    raise exception 'step3 rate snapshot changed';
  end if;
  if v_tv2 is distinct from v_tv1 then
    raise exception 'step3 tariff_version_id changed';
  end if;

  -- 4) New apartment charge must use tariff B
  select p.id, p.area_sqm into v_pid, v_area
  from public.properties as p
  where p.id <> (select min(id) from public.properties)
  order by p.id
  limit 1;

  v_res3 := public.charge_support_fee(v_pid, v_year::text);
  if coalesce((v_res3->>'applied')::boolean, false) is not true then
    raise exception 'step4 new charge failed: %', v_res3;
  end if;

  select a.final_amount, a.rate_eur_per_sqm_year_snapshot
    into v_final2, v_snap2
  from public.support_fee_assessments as a
  where a.property_id = v_pid
    and a.billing_year = v_year
    and lower(coalesce(a.status, 'open')) not in ('void', 'corrected')
  order by a.created_at desc
  limit 1;

  v_expected := round(coalesce(v_area, 0) * v_rate_b, 2);
  if v_snap2 is distinct from v_rate_b then
    raise exception 'step4 new charge used old rate snapshot % (want %)', v_snap2, v_rate_b;
  end if;
  if v_final2 is distinct from v_expected then
    raise exception 'step4 new amount mismatch: got % want %', v_final2, v_expected;
  end if;

  -- 5) Bulk re-run: no duplicates / no reprice; skips existing
  v_bulk := public.charge_support_fee_bulk(v_year::text);
  if coalesce((v_bulk->>'repriced')::int, 0) <> 0 then
    raise exception 'step5 bulk repriced=%', v_bulk;
  end if;
  if coalesce((v_bulk->>'skipped_existing')::int, 0) < 2 then
    raise exception 'step5 expected skips for existing: %', v_bulk;
  end if;

  select count(*) into v_assess_count_after
  from public.support_fee_assessments
  where billing_year = v_year
    and lower(coalesce(status, 'open')) not in ('void', 'corrected');

  raise notice 'OK support-fee no-auto-reprice verify props=% before=% after_tx=% bulk=% first=% second_new=%',
    v_props, v_assess_count_before, v_assess_count_after, v_bulk, v_final1, v_final2;
end;
$$;

rollback;
