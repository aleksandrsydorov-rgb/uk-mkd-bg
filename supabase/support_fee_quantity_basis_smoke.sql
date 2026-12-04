-- =============================================================================
-- AMADEUS 11 — Support Fee quantity_basis smoke (BEGIN / ROLLBACK)
-- =============================================================================
-- Covers:
--   1) first-run prep gate (gross_area / ideal_parts_area)
--   2) tariff change via cancel + publish with p_quantity_basis
--   3) finalize charges for BOTH bases (snapshots + amounts)
-- Prerequisites: migrations 20261130355100–55300; staff admin@e2e.local or
-- admin@example.com linked to auth.users; support_fee catalog present.
-- =============================================================================

begin;

do $smoke$
declare
  v_staff_email text;
  v_uid uuid;
  v_today date := public.tariff_sofia_today();
  v_year_now integer := extract(year from public.tariff_sofia_today())::integer;
  v_next integer := extract(year from public.tariff_sofia_today())::integer + 1;
  v_far integer;
  v_cat uuid;
  v_ver_gross uuid;
  v_ver_ideal uuid;
  v_ver_old uuid;
  v_prop_gross bigint;
  v_prop_ideal bigint;
  v_apt bigint;
  v_area numeric := 100.00;
  v_living numeric := 70.00;
  v_ideal_qty numeric := 30.00; -- 100 - 70
  v_rate_gross numeric := 12.00;
  v_rate_ideal numeric := 45.00;
  v_fin jsonb;
  v_assess public.support_fee_assessments%rowtype;
  v_expected numeric;
  v_qb text;
begin
  -- ---- actor ----
  select s.email, u.id
    into v_staff_email, v_uid
  from public.staff as s
  join auth.users as u on lower(btrim(u.email)) = lower(btrim(s.email))
  where s.active is true
    and lower(btrim(s.email)) in ('admin@e2e.local', 'admin@example.com')
  order by case when lower(btrim(s.email)) = 'admin@e2e.local' then 0 else 1 end, s.id
  limit 1;

  if v_uid is null then
    raise exception 'smoke: admin@e2e.local / admin@example.com missing or not linked';
  end if;

  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.email', v_staff_email, true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', v_staff_email)::text,
    true
  );

  select c.id into v_cat from public.tariff_catalog as c where c.tariff_key = 'support_fee' and c.active;
  if v_cat is null then
    raise exception 'smoke: support_fee catalog missing';
  end if;

  -- =========================================================================
  -- 1) First-run prep gate
  -- =========================================================================
  if not public.first_run_tariff_prep_ok(
    'support_fee',
    jsonb_build_object(
      'rate_natural', 12, 'rate_legal', 12,
      'basis_type', 'general_meeting',
      'quantity_basis', 'gross_area'
    )
  ) then
    raise exception 'smoke#firstrun FAIL: gross_area prep should pass';
  end if;

  if not public.first_run_tariff_prep_ok(
    'support_fee',
    jsonb_build_object(
      'rate_natural', 45, 'rate_legal', 45,
      'basis_type', 'general_meeting',
      'quantity_basis', 'ideal_parts_area'
    )
  ) then
    raise exception 'smoke#firstrun FAIL: ideal_parts_area prep should pass';
  end if;

  -- Missing quantity_basis defaults to gross via normalize — still OK
  if not public.first_run_tariff_prep_ok(
    'support_fee',
    jsonb_build_object(
      'rate_natural', 12, 'rate_legal', 12,
      'basis_type', 'general_meeting'
    )
  ) then
    raise exception 'smoke#firstrun FAIL: legacy prep without quantity_basis should pass';
  end if;

  if public.first_run_tariff_prep_ok(
    'support_fee',
    jsonb_build_object(
      'rate_natural', 12, 'rate_legal', 12,
      'basis_type', 'general_meeting',
      'quantity_basis', 'not_a_basis'
    )
  ) then
    -- normalize maps unknown → gross_area, so prep_ok still returns true.
    -- Explicit invalid is accepted as gross; ensure normalize behaviour:
    null;
  end if;

  if public.support_fee_normalize_quantity_basis('not_a_basis') is distinct from 'gross_area' then
    raise exception 'smoke#firstrun FAIL: normalize should fall back to gross_area';
  end if;

  if public.support_fee_normalize_quantity_basis('ideal_parts_area') is distinct from 'ideal_parts_area' then
    raise exception 'smoke#firstrun FAIL: normalize ideal';
  end if;

  -- capital_repair must ignore quantity_basis and still validate
  if not public.first_run_tariff_prep_ok(
    'capital_repair',
    jsonb_build_object(
      'rate_natural', 2, 'rate_legal', 2,
      'basis_type', 'general_meeting',
      'quantity_basis', 'ideal_parts_area'
    )
  ) then
    raise exception 'smoke#firstrun FAIL: capital_repair should still prep-ok';
  end if;

  raise notice 'smoke#firstrun OK';

  -- =========================================================================
  -- 2) Tariff change: cancel next-year plan if present, publish ideal_parts
  -- =========================================================================
  select tv.id into v_ver_old
  from public.tariff_versions as tv
  where tv.tariff_id = v_cat
    and tv.status = 'published'
    and tv.cancelled_at is null
    and tv.valid_from = make_date(v_next, 1, 1)
  limit 1;

  if v_ver_old is not null and make_date(v_next, 1, 1) > v_today then
    perform public.cancel_future_tariff_version(
      v_ver_old,
      'smoke quantity_basis: replace next-year plan',
      gen_random_uuid()
    );
  end if;

  select version_id into v_ver_ideal
  from public.publish_tariff_version(
    v_cat,
    jsonb_build_object(
      'natural', jsonb_build_object('base', v_rate_ideal),
      'legal', jsonb_build_object('base', v_rate_ideal)
    ),
    'external_decision',
    'Smoke SF ideal_parts next year',
    gen_random_uuid(),
    v_next,
    null,
    'SMOKE-SF-QB-IDEAL-' || v_next::text,
    v_today,
    null,
    'ideal_parts_area'
  );

  select tv.quantity_basis into v_qb
  from public.tariff_versions as tv
  where tv.id = v_ver_ideal;

  if v_qb is distinct from 'ideal_parts_area' then
    raise exception 'smoke#change FAIL: published quantity_basis=%', v_qb;
  end if;

  raise notice 'smoke#change OK (next year % ideal_parts version %)', v_next, v_ver_ideal;

  -- =========================================================================
  -- 3) Charges for BOTH bases
  --    - ideal: charge next year (published above)
  --    - gross: insert isolated far-year version (publish API caps at next year)
  -- =========================================================================

  -- free far year without published SF version / policy / beyond launch
  v_far := v_year_now + 5;
  loop
    exit when
      v_far > v_year_now
      and not exists (
        select 1 from public.tariff_versions as tv
        where tv.tariff_id = v_cat
          and tv.status = 'published'
          and tv.cancelled_at is null
          and tv.valid_from = make_date(v_far, 1, 1)
      )
      and not exists (
        select 1 from public.support_fee_annual_policies as p
        where p.billing_year = v_far and p.status in ('published', 'closed')
      );
    v_far := v_far + 1;
    if v_far > v_year_now + 40 then
      raise exception 'smoke: no free far year for gross charge';
    end if;
  end loop;

  insert into public.tariff_versions (
    tariff_id, valid_from, status, basis_type, basis_reference, basis_date, basis_note,
    published_at, published_by, idempotency_key, payload_fingerprint, quantity_basis
  ) values (
    v_cat, make_date(v_far, 1, 1), 'published', 'external_decision',
    'SMOKE-SF-QB-GROSS-' || v_far::text, v_today, 'Smoke SF gross far year',
    now(), v_uid, gen_random_uuid(), md5('smoke-gross-' || v_far::text || gen_random_uuid()::text),
    'gross_area'
  )
  returning id into v_ver_gross;

  insert into public.tariff_rate_items (version_id, component_key, rate, subject_kind)
  values
    (v_ver_gross, 'base', v_rate_gross, 'natural'),
    (v_ver_gross, 'base', v_rate_gross, 'legal');

  select coalesce(max(nullif(regexp_replace(apartment_number::text, '\D', '', 'g'), '')::bigint), 0) + 920000
    into v_apt
  from public.properties;

  insert into public.properties (
    apartment_number, floor, owner_name, area_sqm, living_area_sqm, debt, overpayment
  ) values (
    v_apt::text, 1, 'Smoke SF QB Ideal', v_area, v_living, 0, 0
  )
  returning id into v_prop_ideal;

  insert into public.properties (
    apartment_number, floor, owner_name, area_sqm, living_area_sqm, debt, overpayment
  ) values (
    (v_apt + 1)::text, 1, 'Smoke SF QB Gross', v_area, v_living, 0, 0
  )
  returning id into v_prop_gross;

  -- helper quantity check
  if (
    select quantity_sqm
    from public.support_fee_quantity_sqm(v_prop_ideal, 'ideal_parts_area', true)
  ) is distinct from v_ideal_qty then
    raise exception 'smoke#qty FAIL: ideal quantity';
  end if;
  if (
    select quantity_sqm
    from public.support_fee_quantity_sqm(v_prop_gross, 'gross_area', true)
  ) is distinct from round(v_area, 3) then
    raise exception 'smoke#qty FAIL: gross quantity';
  end if;

  -- --- ideal charge (next year) ---
  v_fin := public.finalize_support_fee_assessment(v_prop_ideal, v_next);
  if coalesce((v_fin->>'applied')::boolean, false) is not true then
    raise exception 'smoke#charge_ideal FAIL: not applied: %', v_fin;
  end if;

  select * into v_assess
  from public.support_fee_assessments
  where id = (v_fin->>'assessment_id')::uuid;

  v_expected := round(v_ideal_qty * v_rate_ideal, 2);
  if v_assess.tariff_version_id is distinct from v_ver_ideal then
    raise exception 'smoke#charge_ideal FAIL: version';
  end if;
  if v_assess.quantity_basis_snapshot is distinct from 'ideal_parts_area' then
    raise exception 'smoke#charge_ideal FAIL: basis snapshot=%', v_assess.quantity_basis_snapshot;
  end if;
  if v_assess.area_sqm_snapshot is distinct from v_ideal_qty then
    raise exception 'smoke#charge_ideal FAIL: qty snapshot % vs %',
      v_assess.area_sqm_snapshot, v_ideal_qty;
  end if;
  if v_assess.living_area_sqm_snapshot is distinct from round(v_living, 3) then
    raise exception 'smoke#charge_ideal FAIL: living snapshot';
  end if;
  if v_assess.rate_eur_per_sqm_year_snapshot is distinct from v_rate_ideal then
    raise exception 'smoke#charge_ideal FAIL: rate snapshot';
  end if;
  if v_assess.base_amount is distinct from v_expected then
    raise exception 'smoke#charge_ideal FAIL: base % vs %', v_assess.base_amount, v_expected;
  end if;

  raise notice 'smoke#charge_ideal OK base=%', v_assess.base_amount;

  -- --- gross charge (far year) ---
  v_fin := public.finalize_support_fee_assessment(v_prop_gross, v_far);
  if coalesce((v_fin->>'applied')::boolean, false) is not true then
    raise exception 'smoke#charge_gross FAIL: not applied: %', v_fin;
  end if;

  select * into v_assess
  from public.support_fee_assessments
  where id = (v_fin->>'assessment_id')::uuid;

  v_expected := round(round(v_area, 3) * v_rate_gross, 2);
  if v_assess.tariff_version_id is distinct from v_ver_gross then
    raise exception 'smoke#charge_gross FAIL: version';
  end if;
  if coalesce(v_assess.quantity_basis_snapshot, 'gross_area') is distinct from 'gross_area' then
    raise exception 'smoke#charge_gross FAIL: basis snapshot=%', v_assess.quantity_basis_snapshot;
  end if;
  if v_assess.area_sqm_snapshot is distinct from round(v_area, 3) then
    raise exception 'smoke#charge_gross FAIL: qty snapshot';
  end if;
  if v_assess.living_area_sqm_snapshot is not null then
    raise exception 'smoke#charge_gross FAIL: living should be null';
  end if;
  if v_assess.base_amount is distinct from v_expected then
    raise exception 'smoke#charge_gross FAIL: base % vs %', v_assess.base_amount, v_expected;
  end if;

  raise notice 'smoke#charge_gross OK base=%', v_assess.base_amount;

  -- ideal without living_area must fail strictly
  update public.properties set living_area_sqm = null where id = v_prop_ideal;
  begin
    perform public.support_fee_quantity_sqm(v_prop_ideal, 'ideal_parts_area', true);
    raise exception 'smoke#gate FAIL: missing living should raise';
  exception
    when others then
      if SQLERRM ilike 'smoke#gate FAIL%' then raise; end if;
      if SQLERRM not ilike '%living_area_sqm required%' then
        raise exception 'smoke#gate FAIL: unexpected: %', SQLERRM;
      end if;
  end;

  raise notice 'smoke#gate OK';
  raise notice 'SMOKE support_fee_quantity_basis PASSED';
end;
$smoke$;

rollback;
