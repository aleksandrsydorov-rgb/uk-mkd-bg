-- Roll-back verification for submit_electricity_reading(p_meter_id).
-- Does not persist readings/charges. No emails. No real payments.

BEGIN;

DO $verify$
DECLARE
  v_staff_email text := 'admin@e2e.local';
  v_uid uuid;
  v_multi_prop bigint;
  v_single_prop bigint;
  v_other_prop bigint;
  v_m1 uuid;
  v_m2 uuid;
  v_foreign uuid;
  v_single_meter uuid;
  v_key uuid;
  v_key2 uuid;
  v_today date := (now() at time zone 'Europe/Sofia')::date;
  v_row record;
  v_row2 record;
  v_prev_day1 numeric;
  v_prev_night1 numeric;
  v_prev_day2 numeric;
  v_prev_night2 numeric;
  v_cnt int;
  v_err text;
  v_comp text;
  v_natural_prop bigint;
BEGIN
  SELECT u.id INTO v_uid
  FROM auth.users AS u
  WHERE lower(u.email) = lower(v_staff_email)
  LIMIT 1;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'verify FAIL: missing staff user %', v_staff_email;
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.email', v_staff_email, true);
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', v_uid::text, 'role', 'authenticated', 'email', v_staff_email)::text,
    true
  );

  -- Multi-meter apartment (existing data; day/night are NOT two meters)
  SELECT m.property_id INTO v_multi_prop
  FROM public.electricity_meters AS m
  WHERE m.retired_at IS NULL
  GROUP BY m.property_id
  HAVING count(*) >= 2
  ORDER BY count(*) DESC, m.property_id
  LIMIT 1;
  IF v_multi_prop IS NULL THEN
    RAISE EXCEPTION 'verify FAIL: no multi-meter property';
  END IF;

  SELECT m.id INTO v_m1
  FROM public.electricity_meters AS m
  WHERE m.property_id = v_multi_prop AND m.retired_at IS NULL
  ORDER BY m.meter_number, m.id
  LIMIT 1;

  SELECT m.id INTO v_m2
  FROM public.electricity_meters AS m
  WHERE m.property_id = v_multi_prop AND m.retired_at IS NULL AND m.id <> v_m1
  ORDER BY m.meter_number, m.id
  LIMIT 1;

  -- Single-meter apartment
  SELECT m.property_id, m.id INTO v_single_prop, v_single_meter
  FROM public.electricity_meters AS m
  WHERE m.retired_at IS NULL
  GROUP BY m.property_id, m.id
  HAVING (
    SELECT count(*) FROM public.electricity_meters AS x
    WHERE x.property_id = m.property_id AND x.retired_at IS NULL
  ) = 1
  ORDER BY m.property_id
  LIMIT 1;
  IF v_single_prop IS NULL THEN
    RAISE EXCEPTION 'verify FAIL: no single-meter property';
  END IF;

  SELECT m.property_id, m.id INTO v_other_prop, v_foreign
  FROM public.electricity_meters AS m
  WHERE m.retired_at IS NULL AND m.property_id <> v_multi_prop
  ORDER BY m.property_id
  LIMIT 1;

  SELECT coalesce(
    (
      SELECT r.value FROM public.meter_readings AS r
      WHERE r.electricity_meter_id = v_m1 AND r.meter_type = 'electricity_day'
        AND coalesce(r.status, 'active') = 'active'
      ORDER BY r.reading_date DESC, r.value DESC, r.created_at DESC, r.id DESC LIMIT 1
    ),
    (SELECT mm.initial_day_reading FROM public.electricity_meters AS mm WHERE mm.id = v_m1)
  ) INTO v_prev_day1;
  SELECT coalesce(
    (
      SELECT r.value FROM public.meter_readings AS r
      WHERE r.electricity_meter_id = v_m1 AND r.meter_type = 'electricity_night'
        AND coalesce(r.status, 'active') = 'active'
      ORDER BY r.reading_date DESC, r.value DESC, r.created_at DESC, r.id DESC LIMIT 1
    ),
    (SELECT mm.initial_night_reading FROM public.electricity_meters AS mm WHERE mm.id = v_m1)
  ) INTO v_prev_night1;

  SELECT coalesce(
    (
      SELECT r.value FROM public.meter_readings AS r
      WHERE r.electricity_meter_id = v_m2 AND r.meter_type = 'electricity_day'
        AND coalesce(r.status, 'active') = 'active'
      ORDER BY r.reading_date DESC, r.value DESC, r.created_at DESC, r.id DESC LIMIT 1
    ),
    (SELECT mm.initial_day_reading FROM public.electricity_meters AS mm WHERE mm.id = v_m2)
  ) INTO v_prev_day2;
  SELECT coalesce(
    (
      SELECT r.value FROM public.meter_readings AS r
      WHERE r.electricity_meter_id = v_m2 AND r.meter_type = 'electricity_night'
        AND coalesce(r.status, 'active') = 'active'
      ORDER BY r.reading_date DESC, r.value DESC, r.created_at DESC, r.id DESC LIMIT 1
    ),
    (SELECT mm.initial_night_reading FROM public.electricity_meters AS mm WHERE mm.id = v_m2)
  ) INTO v_prev_night2;

  -- 1) Ambiguous call without meter_id must fail
  v_err := NULL;
  BEGIN
    PERFORM * FROM public.submit_electricity_reading(
      v_multi_prop, v_prev_day1 + 0.1, v_prev_night1 + 0.1, v_today, gen_random_uuid()
    );
    RAISE EXCEPTION 'expected ambiguous reject';
  EXCEPTION
    WHEN OTHERS THEN
      v_err := SQLERRM;
      IF v_err ILIKE '%expected ambiguous%' THEN RAISE; END IF;
      IF v_err NOT ILIKE '%Multiple active electricity meters%' THEN
        RAISE EXCEPTION 'verify#ambiguous FAIL: %', v_err;
      END IF;
  END;
  RAISE NOTICE 'OK ambiguous without meter_id';

  -- 2) Foreign meter must fail
  v_err := NULL;
  BEGIN
    PERFORM * FROM public.submit_electricity_reading(
      v_multi_prop, v_prev_day1 + 0.1, v_prev_night1 + 0.1, v_today, gen_random_uuid(), v_foreign
    );
    RAISE EXCEPTION 'expected foreign reject';
  EXCEPTION
    WHEN OTHERS THEN
      v_err := SQLERRM;
      IF v_err ILIKE '%expected foreign%' THEN RAISE; END IF;
      IF v_err NOT ILIKE '%Electricity meter not found for property%' THEN
        RAISE EXCEPTION 'verify#foreign FAIL: %', v_err;
      END IF;
  END;
  RAISE NOTICE 'OK foreign meter rejected';

  -- 3) Independent day/night pair on meter 1
  v_key := gen_random_uuid();
  SELECT * INTO v_row
  FROM public.submit_electricity_reading(
    v_multi_prop,
    round(v_prev_day1 + 1.0, 3),
    round(v_prev_night1 + 1.5, 3),
    v_today,
    v_key,
    v_m1
  );
  IF NOT EXISTS (
    SELECT 1 FROM public.meter_readings AS r
    WHERE r.id = v_row.day_reading_id AND r.electricity_meter_id = v_m1 AND r.meter_type = 'electricity_day'
  ) THEN
    RAISE EXCEPTION 'verify#m1 FAIL: day meter bind';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.meter_readings AS r
    WHERE r.id = v_row.night_reading_id AND r.electricity_meter_id = v_m1 AND r.meter_type = 'electricity_night'
  ) THEN
    RAISE EXCEPTION 'verify#m1 FAIL: night meter bind';
  END IF;
  IF v_row.previous_day IS DISTINCT FROM round(v_prev_day1, 3) THEN
    RAISE EXCEPTION 'verify#m1 FAIL: previous day % vs %', v_row.previous_day, v_prev_day1;
  END IF;
  RAISE NOTICE 'OK meter1 day/night bind charge_created=%', v_row.charge_created;

  -- 4) Independent pair on meter 2 (same apartment)
  v_key2 := gen_random_uuid();
  SELECT * INTO v_row2
  FROM public.submit_electricity_reading(
    v_multi_prop,
    round(v_prev_day2 + 2.0, 3),
    round(v_prev_night2 + 2.5, 3),
    v_today,
    v_key2,
    v_m2
  );
  IF NOT EXISTS (
    SELECT 1 FROM public.meter_readings AS r
    WHERE r.id = v_row2.day_reading_id AND r.electricity_meter_id = v_m2
  ) THEN
    RAISE EXCEPTION 'verify#m2 FAIL: meter bind';
  END IF;
  IF v_row.day_reading_id = v_row2.day_reading_id THEN
    RAISE EXCEPTION 'verify#independent FAIL: same day reading id';
  END IF;
  RAISE NOTICE 'OK independent meters m1=% m2=%', v_m1, v_m2;

  -- 5) Idempotent retry (no duplicate)
  SELECT count(*) INTO v_cnt
  FROM public.meter_readings
  WHERE electricity_meter_id = v_m1 AND coalesce(status, 'active') = 'active';
  SELECT * INTO v_row2
  FROM public.submit_electricity_reading(
    v_multi_prop,
    round(v_prev_day1 + 1.0, 3),
    round(v_prev_night1 + 1.5, 3),
    v_today,
    v_key,
    v_m1
  );
  IF v_row2.day_reading_id IS DISTINCT FROM v_row.day_reading_id THEN
    RAISE EXCEPTION 'verify#idempotent FAIL: new reading id';
  END IF;
  IF (
    SELECT count(*) FROM public.meter_readings
    WHERE electricity_meter_id = v_m1 AND coalesce(status, 'active') = 'active'
  ) <> v_cnt THEN
    RAISE EXCEPTION 'verify#idempotent FAIL: duplicate reading row';
  END IF;
  RAISE NOTICE 'OK idempotent retry';

  -- 6) Single-meter old 5-arg call works
  SELECT coalesce(
    (
      SELECT r.value FROM public.meter_readings AS r
      WHERE r.electricity_meter_id = v_single_meter AND r.meter_type = 'electricity_day'
        AND coalesce(r.status, 'active') = 'active'
      ORDER BY r.reading_date DESC, r.value DESC, r.created_at DESC, r.id DESC LIMIT 1
    ),
    (SELECT mm.initial_day_reading FROM public.electricity_meters AS mm WHERE mm.id = v_single_meter)
  ) INTO v_prev_day1;
  SELECT coalesce(
    (
      SELECT r.value FROM public.meter_readings AS r
      WHERE r.electricity_meter_id = v_single_meter AND r.meter_type = 'electricity_night'
        AND coalesce(r.status, 'active') = 'active'
      ORDER BY r.reading_date DESC, r.value DESC, r.created_at DESC, r.id DESC LIMIT 1
    ),
    (SELECT mm.initial_night_reading FROM public.electricity_meters AS mm WHERE mm.id = v_single_meter)
  ) INTO v_prev_night1;

  v_key := gen_random_uuid();
  SELECT * INTO v_row
  FROM public.submit_electricity_reading(
    v_single_prop,
    round(v_prev_day1 + 0.5, 3),
    round(v_prev_night1 + 0.5, 3),
    v_today,
    v_key
  );
  IF NOT EXISTS (
    SELECT 1 FROM public.meter_readings AS r
    WHERE r.id = v_row.day_reading_id AND r.electricity_meter_id = v_single_meter
  ) THEN
    RAISE EXCEPTION 'verify#single FAIL: meter %', v_single_meter;
  END IF;
  RAISE NOTICE 'OK single-meter 5-arg call charge_created=%', v_row.charge_created;

  -- 7) Composition: null entity_kind → unknown; natural_person → natural
  SELECT public.property_ownership_composition(v_multi_prop, v_today) INTO v_comp;
  IF v_comp IS DISTINCT FROM 'unknown' THEN
    -- Multi-meter props on this stand typically have null entity_kind.
    RAISE NOTICE 'composition multi=% (expected unknown when entity_kind null)', v_comp;
  ELSE
    RAISE NOTICE 'OK composition unknown for null entity_kind';
  END IF;

  SELECT r.property_id INTO v_natural_prop
  FROM public.property_registry_people AS r
  WHERE r.relation_type = 'owner'
    AND r.deregistered_at IS NULL
    AND r.entity_kind = 'natural_person'
  LIMIT 1;
  IF v_natural_prop IS NOT NULL THEN
    SELECT public.property_ownership_composition(v_natural_prop, v_today) INTO v_comp;
    IF v_comp IS DISTINCT FROM 'natural' THEN
      RAISE EXCEPTION 'verify#composition natural FAIL: %', v_comp;
    END IF;
    RAISE NOTICE 'OK composition natural for property %', v_natural_prop;
  END IF;

  -- 8) Water regression smoke: function still accepts meter_id arg
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'submit_water_reading'
      AND pg_get_function_identity_arguments(p.oid) ILIKE '%p_meter_id%'
  ) THEN
    RAISE EXCEPTION 'verify#water FAIL: submit_water_reading lost p_meter_id';
  END IF;
  RAISE NOTICE 'OK water submit_water_reading still has p_meter_id';

  RAISE NOTICE 'ALL CHECKS PASSED (will rollback)';
END;
$verify$;

ROLLBACK;

SELECT count(*) AS properties_after FROM public.properties;
