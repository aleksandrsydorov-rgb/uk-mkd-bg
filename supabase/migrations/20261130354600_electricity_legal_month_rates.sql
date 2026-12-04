-- AMADEUS 11 — monthly legal-entity electricity rates.
-- Catalog «Тарифы» keeps natural-person day/night only.
-- Legal rates: admin/accountant approve once per calendar month (Sofia),
-- charge all pending readings in that month, then auto-charge new submits.

CREATE TABLE IF NOT EXISTS public.electricity_legal_month_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  billing_year integer NOT NULL
    CHECK (billing_year >= 2000 AND billing_year <= 2100),
  billing_month integer NOT NULL
    CHECK (billing_month >= 1 AND billing_month <= 12),
  day_rate_eur_per_kwh numeric(12, 6) NOT NULL
    CHECK (day_rate_eur_per_kwh >= 0),
  night_rate_eur_per_kwh numeric(12, 6) NOT NULL
    CHECK (night_rate_eur_per_kwh >= 0),
  approved_at timestamptz NOT NULL DEFAULT now(),
  approved_by_email text NOT NULL,
  CONSTRAINT electricity_legal_month_rates_period_uidx
    UNIQUE (billing_year, billing_month)
);

COMMENT ON TABLE public.electricity_legal_month_rates IS
  'Legal-entity electricity day/night rates for one calendar month (Europe/Sofia). Snapshot on each charge; later month changes do not rewrite old charges.';

ALTER TABLE public.electricity_legal_month_rates ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.electricity_legal_month_rates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.electricity_legal_month_rates TO service_role;

CREATE OR REPLACE FUNCTION public.electricity_can_approve_legal_month()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.has_staff_role('администрация')
      OR public.has_staff_role('бухгалтер');
$$;

REVOKE ALL ON FUNCTION public.electricity_can_approve_legal_month() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.electricity_can_approve_legal_month() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.electricity_legal_month_rate_for(
  p_reading_date date
)
RETURNS TABLE(
  day_rate_eur_per_kwh numeric,
  night_rate_eur_per_kwh numeric,
  billing_year integer,
  billing_month integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    r.day_rate_eur_per_kwh,
    r.night_rate_eur_per_kwh,
    r.billing_year,
    r.billing_month
  FROM public.electricity_legal_month_rates AS r
  WHERE r.billing_year = extract(year FROM p_reading_date)::integer
    AND r.billing_month = extract(month FROM p_reading_date)::integer
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.electricity_legal_month_rate_for(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.electricity_legal_month_rate_for(date) TO authenticated, service_role;

-- Post charge+ledger for one legal reading pair using given rates (idempotent).
CREATE OR REPLACE FUNCTION public.electricity_post_legal_reading_charge(
  p_day_reading_id bigint,
  p_night_reading_id bigint,
  p_day_rate numeric,
  p_night_rate numeric,
  p_recorded_by_email text,
  p_idempotency_key uuid
)
RETURNS TABLE(
  charge_id uuid,
  total_amount_eur numeric,
  charge_created boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_day public.meter_readings%ROWTYPE;
  v_night public.meter_readings%ROWTYPE;
  v_charge public.electricity_charges%ROWTYPE;
  v_prev_day numeric;
  v_prev_night numeric;
  v_day_rate numeric;
  v_night_rate numeric;
  v_billing_path text;
  v_inserted boolean := false;
BEGIN
  v_day_rate := public.electricity_assert_rate(p_day_rate);
  v_night_rate := public.electricity_assert_rate(p_night_rate);

  SELECT r.* INTO v_day FROM public.meter_readings AS r WHERE r.id = p_day_reading_id FOR UPDATE;
  SELECT r.* INTO v_night FROM public.meter_readings AS r WHERE r.id = p_night_reading_id FOR UPDATE;

  IF v_day.id IS NULL OR v_night.id IS NULL
     OR v_day.meter_type IS DISTINCT FROM 'electricity_day'
     OR v_night.meter_type IS DISTINCT FROM 'electricity_night'
     OR v_day.property_id IS DISTINCT FROM v_night.property_id
     OR v_day.electricity_meter_id IS DISTINCT FROM v_night.electricity_meter_id
     OR v_day.reading_date IS DISTINCT FROM v_night.reading_date
     OR v_day.idempotency_key IS DISTINCT FROM v_night.idempotency_key THEN
    RAISE EXCEPTION 'electricity: readings are not a pair' USING errcode = '22023';
  END IF;
  IF coalesce(v_day.status, 'active') IS DISTINCT FROM 'active'
     OR coalesce(v_night.status, 'active') IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'reading is not active' USING errcode = '22023';
  END IF;
  IF v_day.reading_kind = 'opening' OR v_night.reading_kind = 'opening' THEN
    RAISE EXCEPTION 'electricity: opening readings are not charged here' USING errcode = '22023';
  END IF;

  SELECT c.*
    INTO v_charge
  FROM public.electricity_charges AS c
  WHERE c.day_reading_id = v_day.id
     OR c.night_reading_id = v_night.id
  FOR UPDATE;

  IF v_charge.id IS NOT NULL THEN
    charge_id := v_charge.id;
    total_amount_eur := v_charge.total_amount_eur;
    charge_created := false;
    RETURN NEXT;
    RETURN;
  END IF;

  v_billing_path := public.electricity_billing_path(
    v_day.electricity_meter_id,
    v_day.property_id,
    v_day.reading_date
  );
  IF v_billing_path IS DISTINCT FROM 'legal' THEN
    RAISE EXCEPTION 'electricity: legal-entity calculation does not apply' USING errcode = '22023';
  END IF;

  SELECT b.previous_value INTO v_prev_day FROM public.electricity_register_baseline(v_day.id) AS b;
  SELECT b.previous_value INTO v_prev_night FROM public.electricity_register_baseline(v_night.id) AS b;
  IF v_day.value < v_prev_day OR v_night.value < v_prev_night THEN
    RAISE EXCEPTION 'Current reading cannot be lower than previous.';
  END IF;

  BEGIN
    INSERT INTO public.electricity_charges (
      property_id,
      day_reading_id,
      night_reading_id,
      reading_date,
      previous_day,
      current_day,
      previous_night,
      current_night,
      tariff_id,
      tariff_version_id,
      day_tariff_eur_per_kwh,
      night_tariff_eur_per_kwh,
      recorded_by_email,
      idempotency_key,
      calculation_basis
    ) VALUES (
      v_day.property_id,
      v_day.id,
      v_night.id,
      v_day.reading_date,
      v_prev_day,
      v_day.value,
      v_prev_night,
      v_night.value,
      NULL,
      NULL,
      v_day_rate,
      v_night_rate,
      nullif(btrim(p_recorded_by_email), ''),
      coalesce(p_idempotency_key, v_day.idempotency_key),
      'legal_reading'
    )
    RETURNING * INTO v_charge;
    v_inserted := true;
  EXCEPTION
    WHEN unique_violation THEN
      SELECT c.*
        INTO v_charge
      FROM public.electricity_charges AS c
      WHERE c.day_reading_id = v_day.id
         OR c.night_reading_id = v_night.id
      LIMIT 1;
      IF v_charge.id IS NULL THEN
        RAISE;
      END IF;
  END;

  IF v_inserted AND v_charge.total_amount_eur > 0 THEN
    INSERT INTO public.electricity_ledger (
      property_id,
      charge_id,
      kind,
      amount_eur,
      note,
      recorded_by_email,
      idempotency_key
    ) VALUES (
      v_charge.property_id,
      v_charge.id,
      'charge',
      v_charge.total_amount_eur,
      NULL,
      v_charge.recorded_by_email,
      v_charge.idempotency_key
    )
    ON CONFLICT DO NOTHING;
  END IF;

  charge_id := v_charge.id;
  total_amount_eur := v_charge.total_amount_eur;
  charge_created := v_inserted;
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION public.electricity_post_legal_reading_charge(bigint, bigint, numeric, numeric, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.electricity_post_legal_reading_charge(bigint, bigint, numeric, numeric, text, uuid)
  TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_get_electricity_legal_month_rate(
  p_year integer DEFAULT NULL,
  p_month integer DEFAULT NULL
)
RETURNS TABLE(
  billing_year integer,
  billing_month integer,
  day_rate_eur_per_kwh numeric,
  night_rate_eur_per_kwh numeric,
  approved_at timestamptz,
  approved_by_email text,
  pending_count integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_today date := public.tariff_sofia_today();
  v_year integer := coalesce(p_year, extract(year FROM v_today)::integer);
  v_month integer := coalesce(p_month, extract(month FROM v_today)::integer);
  v_pending integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authorized.' USING errcode = '28000';
  END IF;
  IF NOT (
    public.has_staff_role('администрация')
    OR public.has_staff_role('бухгалтер')
    OR public.has_staff_role('инженер')
  ) THEN
    RAISE EXCEPTION 'Not authorized.' USING errcode = '42501';
  END IF;

  SELECT count(*)::integer
    INTO v_pending
  FROM public.admin_list_pending_electricity_readings() AS p
  WHERE p.block_reason IS NULL
    AND extract(year FROM p.reading_date)::integer = v_year
    AND extract(month FROM p.reading_date)::integer = v_month;

  RETURN QUERY
  SELECT
    v_year,
    v_month,
    r.day_rate_eur_per_kwh,
    r.night_rate_eur_per_kwh,
    r.approved_at,
    r.approved_by_email,
    v_pending
  FROM (SELECT 1) AS _
  LEFT JOIN public.electricity_legal_month_rates AS r
    ON r.billing_year = v_year
   AND r.billing_month = v_month;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_get_electricity_legal_month_rate(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_electricity_legal_month_rate(integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_approve_electricity_legal_month_rate(
  p_day_rate numeric,
  p_night_rate numeric,
  p_year integer DEFAULT NULL,
  p_month integer DEFAULT NULL,
  p_idempotency_key uuid DEFAULT NULL
)
RETURNS TABLE(
  billing_year integer,
  billing_month integer,
  day_rate_eur_per_kwh numeric,
  night_rate_eur_per_kwh numeric,
  approved_at timestamptz,
  charged_count integer,
  pending_remaining integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_email text;
  v_today date := public.tariff_sofia_today();
  v_year integer := coalesce(p_year, extract(year FROM v_today)::integer);
  v_month integer := coalesce(p_month, extract(month FROM v_today)::integer);
  v_day_rate numeric;
  v_night_rate numeric;
  v_existing public.electricity_legal_month_rates%ROWTYPE;
  v_row record;
  v_charged integer := 0;
  v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
  v_pending_left integer := 0;
BEGIN
  PERFORM public.assert_building_module_workplace_ready('electricity');

  v_email := nullif(btrim(auth.email()), '');
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Not authorized.' USING errcode = '28000';
  END IF;
  IF NOT public.electricity_can_approve_legal_month() THEN
    RAISE EXCEPTION 'Not authorized.' USING errcode = '42501';
  END IF;

  v_day_rate := public.electricity_assert_rate(p_day_rate);
  v_night_rate := public.electricity_assert_rate(p_night_rate);

  SELECT r.*
    INTO v_existing
  FROM public.electricity_legal_month_rates AS r
  WHERE r.billing_year = v_year
    AND r.billing_month = v_month
  FOR UPDATE;

  IF v_existing.id IS NOT NULL THEN
    IF v_existing.day_rate_eur_per_kwh IS DISTINCT FROM v_day_rate
       OR v_existing.night_rate_eur_per_kwh IS DISTINCT FROM v_night_rate THEN
      RAISE EXCEPTION 'electricity: legal month rates are locked until next month'
        USING errcode = '55000';
    END IF;
  ELSE
    INSERT INTO public.electricity_legal_month_rates (
      billing_year,
      billing_month,
      day_rate_eur_per_kwh,
      night_rate_eur_per_kwh,
      approved_by_email
    ) VALUES (
      v_year,
      v_month,
      v_day_rate,
      v_night_rate,
      v_email
    )
    RETURNING * INTO v_existing;
  END IF;

  FOR v_row IN
    SELECT p.day_reading_id, p.night_reading_id
    FROM public.admin_list_pending_electricity_readings() AS p
    WHERE p.block_reason IS NULL
      AND extract(year FROM p.reading_date)::integer = v_year
      AND extract(month FROM p.reading_date)::integer = v_month
  LOOP
    PERFORM public.electricity_post_legal_reading_charge(
      v_row.day_reading_id,
      v_row.night_reading_id,
      v_day_rate,
      v_night_rate,
      v_email,
      gen_random_uuid()
    );
    v_charged := v_charged + 1;
  END LOOP;

  SELECT count(*)::integer
    INTO v_pending_left
  FROM public.admin_list_pending_electricity_readings() AS p
  WHERE p.block_reason IS NULL
    AND extract(year FROM p.reading_date)::integer = v_year
    AND extract(month FROM p.reading_date)::integer = v_month;

  billing_year := v_existing.billing_year;
  billing_month := v_existing.billing_month;
  day_rate_eur_per_kwh := v_existing.day_rate_eur_per_kwh;
  night_rate_eur_per_kwh := v_existing.night_rate_eur_per_kwh;
  approved_at := v_existing.approved_at;
  charged_count := v_charged;
  pending_remaining := v_pending_left;
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION public.admin_approve_electricity_legal_month_rate(numeric, numeric, integer, integer, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_approve_electricity_legal_month_rate(numeric, numeric, integer, integer, uuid)
  TO authenticated;

-- Patch confirm_electricity_legal_charge: allow accountant.
CREATE OR REPLACE FUNCTION public.confirm_electricity_legal_charge(
  p_day_reading_id bigint,
  p_night_reading_id bigint,
  p_day_rate numeric,
  p_night_rate numeric,
  p_idempotency_key uuid
)
RETURNS TABLE(
  charge_id uuid,
  property_id bigint,
  day_reading_id bigint,
  night_reading_id bigint,
  day_tariff_eur_per_kwh numeric,
  night_tariff_eur_per_kwh numeric,
  day_amount_eur numeric,
  night_amount_eur numeric,
  total_amount_eur numeric,
  charge_created boolean,
  recorded_by_email text,
  confirmed_at timestamp with time zone
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $BODY$
DECLARE
  v_email text;
  v_day public.meter_readings%ROWTYPE;
  v_posted record;
  v_charge public.electricity_charges%ROWTYPE;
  v_month record;
BEGIN
  PERFORM public.assert_building_module_workplace_ready('electricity');

  v_email := nullif(btrim(auth.email()), '');
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Not authorized.';
  END IF;
  IF NOT (
    public.has_staff_role('администрация')
    OR public.has_staff_role('инженер')
    OR public.has_staff_role('бухгалтер')
  ) THEN
    RAISE EXCEPTION 'Not authorized.';
  END IF;
  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Idempotency key is required.';
  END IF;

  SELECT r.* INTO v_day FROM public.meter_readings AS r WHERE r.id = p_day_reading_id;
  IF v_day.id IS NULL THEN
    RAISE EXCEPTION 'electricity: readings are not a pair' USING errcode = '22023';
  END IF;

  -- Prefer locked month rates when present (ignore divergent card input).
  SELECT m.* INTO v_month FROM public.electricity_legal_month_rate_for(v_day.reading_date) AS m;
  IF v_month.day_rate_eur_per_kwh IS NOT NULL THEN
    SELECT *
      INTO v_posted
    FROM public.electricity_post_legal_reading_charge(
      p_day_reading_id,
      p_night_reading_id,
      v_month.day_rate_eur_per_kwh,
      v_month.night_rate_eur_per_kwh,
      v_email,
      p_idempotency_key
    );
  ELSE
    SELECT *
      INTO v_posted
    FROM public.electricity_post_legal_reading_charge(
      p_day_reading_id,
      p_night_reading_id,
      p_day_rate,
      p_night_rate,
      v_email,
      p_idempotency_key
    );
  END IF;

  SELECT c.* INTO v_charge FROM public.electricity_charges AS c WHERE c.id = v_posted.charge_id;

  RETURN QUERY
  SELECT
    v_charge.id,
    v_charge.property_id,
    v_charge.day_reading_id,
    v_charge.night_reading_id,
    v_charge.day_tariff_eur_per_kwh,
    v_charge.night_tariff_eur_per_kwh,
    v_charge.day_amount_eur,
    v_charge.night_amount_eur,
    v_charge.total_amount_eur,
    v_posted.charge_created,
    v_charge.recorded_by_email,
    v_charge.created_at;
END;
$BODY$;

REVOKE ALL ON FUNCTION public.confirm_electricity_legal_charge(bigint, bigint, numeric, numeric, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_electricity_legal_charge(bigint, bigint, numeric, numeric, uuid)
  TO authenticated;

-- Auto-charge legal submits when the month rate is already approved.

CREATE OR REPLACE FUNCTION public.submit_electricity_reading(p_property_id bigint, p_day_reading numeric, p_night_reading numeric, p_reading_date date, p_idempotency_key uuid, p_meter_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(day_reading_id bigint, night_reading_id bigint, property_id bigint, reading_date date, previous_day numeric, current_day numeric, consumption_day numeric, previous_night numeric, current_night numeric, consumption_night numeric, submitted_source text, day_tariff_eur_per_kwh numeric, night_tariff_eur_per_kwh numeric, day_amount_eur numeric, night_amount_eur numeric, total_amount_eur numeric, charge_created boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_email text;
  v_mode text;
  v_is_owner boolean;
  v_is_el_staff boolean;
  v_via text;
  v_day numeric(12, 3);
  v_night numeric(12, 3);
  v_prev_day numeric;
  v_prev_night numeric;
  v_last_day public.meter_readings%rowtype;
  v_last_night public.meter_readings%rowtype;
  v_existing_day public.meter_readings%rowtype;
  v_existing_night public.meter_readings%rowtype;
  v_day_id bigint;
  v_night_id bigint;
  v_now timestamptz := now();
  v_meter public.electricity_meters%rowtype;
  v_meter_count integer;
  v_resolved record;
  v_version_id uuid;
  v_day_rate numeric;
  v_night_rate numeric;
  v_charge public.electricity_charges%rowtype;
  v_cons_day numeric;
  v_cons_night numeric;
  v_day_amt numeric(12, 2);
  v_night_amt numeric(12, 2);
  v_total numeric(12, 2);
  v_charge_created boolean := false;
  v_billing_path text;
begin
  perform public.assert_building_module_workplace_ready('electricity');

  v_email := nullif(btrim(auth.email()), '');
  if v_email is null then
    raise exception 'Not authorized.';
  end if;

  if p_idempotency_key is null then
    raise exception 'Idempotency key is required.';
  end if;

  if p_property_id is null then
    raise exception 'Property not found.';
  end if;

  if p_reading_date is null then
    raise exception 'Reading date is required.';
  end if;

  if p_day_reading is null or p_night_reading is null then
    raise exception 'Current reading is required.';
  end if;

  v_day := round(p_day_reading, 3);
  v_night := round(p_night_reading, 3);

  if v_day < 0 or v_night < 0 then
    raise exception 'Current reading cannot be negative.';
  end if;

  if p_reading_date > (now() at time zone 'Europe/Sofia')::date then
    raise exception 'Reading date cannot be in the future.';
  end if;

  select coalesce(nullif(btrim(bs.electricity_mode), ''), 'owner_and_staff')
    into v_mode
  from public.building_settings as bs
  where bs.id = 1;

  if v_mode is null then
    v_mode := 'owner_and_staff';
  end if;

  v_is_owner := public.owns_property(p_property_id);
  v_is_el_staff :=
    public.has_staff_role('�������������')
    or public.has_staff_role('�������');

  if v_mode = 'disabled' then
    raise exception 'Electricity readings are disabled.';
  elsif v_mode = 'staff_only' then
    if not v_is_el_staff then
      raise exception 'Not authorized.';
    end if;
    v_via := 'staff';
  elsif v_mode = 'owner_and_staff' then
    if v_is_el_staff then
      v_via := 'staff';
    elsif v_is_owner then
      v_via := 'owner';
    elsif public.guest_has_action(p_property_id, 'electricity.submit_readings') then
      v_via := 'guest';
    else
      raise exception 'Not authorized.';
    end if;
  else
    raise exception 'Not authorized.';
  end if;

  perform 1
  from public.properties as p
  where p.id = p_property_id
  for update;

  if not found then
    raise exception 'Property not found.';
  end if;

  -- Resolve physical meter (day/night are registers on this row).
  if p_meter_id is not null then
    select m.*
      into v_meter
    from public.electricity_meters as m
    where m.id = p_meter_id
      and m.property_id = p_property_id
      and m.retired_at is null
    for update;

    if not found then
      raise exception 'Electricity meter not found for property.';
    end if;
  else
    select count(*)::integer
      into v_meter_count
    from public.electricity_meters as m
    where m.property_id = p_property_id
      and m.retired_at is null;

    if v_meter_count = 0 then
      raise exception 'Electricity meter is not assigned.';
    end if;

    if v_meter_count > 1 then
      raise exception 'Multiple active electricity meters; meter_id is required.';
    end if;

    select m.*
      into v_meter
    from public.electricity_meters as m
    where m.property_id = p_property_id
      and m.retired_at is null
    for update;
  end if;

  if p_reading_date < v_meter.installed_at then
    raise exception 'Reading date cannot be earlier than meter installation date.';
  end if;

  -- Idempotency BEFORE live tariff resolve (never reprice old ops).
  select d.*
    into v_existing_day
  from public.meter_readings as d
  where d.idempotency_key = p_idempotency_key
    and d.meter_type = 'electricity_day';

  select n.*
    into v_existing_night
  from public.meter_readings as n
  where n.idempotency_key = p_idempotency_key
    and n.meter_type = 'electricity_night';

  if v_existing_day.id is not null or v_existing_night.id is not null then
    if v_existing_day.id is null or v_existing_night.id is null
       or v_existing_day.property_id is distinct from p_property_id
       or v_existing_night.property_id is distinct from p_property_id
       or v_existing_day.value is distinct from v_day
       or v_existing_night.value is distinct from v_night
       or v_existing_day.reading_date is distinct from p_reading_date
       or v_existing_night.reading_date is distinct from p_reading_date
       or (p_meter_id is not null and (
            v_existing_day.electricity_meter_id is distinct from p_meter_id
            or v_existing_night.electricity_meter_id is distinct from p_meter_id
          )) then
      raise exception 'Idempotency key conflict.';
    end if;

    select c.*
      into v_charge
    from public.electricity_charges as c
    where c.idempotency_key = p_idempotency_key;

    if v_charge.id is null then
      select b.previous_value
        into v_prev_day
      from public.electricity_register_baseline(v_existing_day.id) as b;
      select b.previous_value
        into v_prev_night
      from public.electricity_register_baseline(v_existing_night.id) as b;
      if v_prev_day is null then
        v_prev_day := v_existing_day.value;
      end if;
      if v_prev_night is null then
        v_prev_night := v_existing_night.value;
      end if;
      return query
      select
        v_existing_day.id,
        v_existing_night.id,
        p_property_id,
        p_reading_date,
        v_prev_day,
        v_existing_day.value,
        v_existing_day.value - v_prev_day,
        v_prev_night,
        v_existing_night.value,
        v_existing_night.value - v_prev_night,
        coalesce(v_existing_day.submitted_source, v_via),
        null::numeric,
        null::numeric,
        null::numeric,
        null::numeric,
        null::numeric,
        false;
      return;
    end if;

    v_charge_created := exists (
      select 1
      from public.electricity_ledger as l
      where l.charge_id = v_charge.id
        and l.kind = 'charge'
    );

    return query
    select
      v_existing_day.id,
      v_existing_night.id,
      p_property_id,
      p_reading_date,
      v_charge.previous_day,
      v_charge.current_day,
      v_charge.consumption_day,
      v_charge.previous_night,
      v_charge.current_night,
      v_charge.consumption_night,
      coalesce(v_existing_day.submitted_source, v_via),
      v_charge.day_tariff_eur_per_kwh,
      v_charge.night_tariff_eur_per_kwh,
      v_charge.day_amount_eur,
      v_charge.night_amount_eur,
      v_charge.total_amount_eur,
      v_charge_created;
    return;
  end if;

  -- Deterministic previous baselines per physical meter + register.
  select r.*
    into v_last_day
  from public.meter_readings as r
  where r.property_id = p_property_id
    and r.meter_type = 'electricity_day'
    and r.electricity_meter_id = v_meter.id
    and coalesce(r.status, 'active') = 'active'
  order by r.reading_date desc, r.value desc, r.created_at desc, r.id desc
  limit 1
  for update;

  select r.*
    into v_last_night
  from public.meter_readings as r
  where r.property_id = p_property_id
    and r.meter_type = 'electricity_night'
    and r.electricity_meter_id = v_meter.id
    and coalesce(r.status, 'active') = 'active'
  order by r.reading_date desc, r.value desc, r.created_at desc, r.id desc
  limit 1
  for update;

  if v_last_day.id is null then
    v_prev_day := v_meter.initial_day_reading;
  else
    v_prev_day := v_last_day.value;
  end if;

  if v_last_night.id is null then
    v_prev_night := v_meter.initial_night_reading;
  else
    v_prev_night := v_last_night.value;
  end if;

  if v_last_day.reading_date is not null and p_reading_date < v_last_day.reading_date then
    raise exception 'Reading date cannot be earlier than previous reading.';
  end if;

  if v_last_night.reading_date is not null and p_reading_date < v_last_night.reading_date then
    raise exception 'Reading date cannot be earlier than previous reading.';
  end if;

  if v_day < v_prev_day then
    raise exception 'Current reading cannot be lower than previous.';
  end if;

  if v_night < v_prev_night then
    raise exception 'Current reading cannot be lower than previous.';
  end if;

  -- Payer type as of reading date (historical links must not fake current).
  v_billing_path := public.electricity_billing_path(v_meter.id, p_property_id, p_reading_date);

  if v_billing_path = 'legal' then
    -- Legal apartments store the reading; charge only when the month rate is approved.
    insert into public.meter_readings (
      property_id, meter_type, value, reading_date, submitted_by, submitted_source,
      idempotency_key, electricity_meter_id, created_at
    ) values (
      p_property_id, 'electricity_day', v_day, p_reading_date, v_email, v_via,
      p_idempotency_key, v_meter.id, v_now
    )
    returning id into v_day_id;

    insert into public.meter_readings (
      property_id, meter_type, value, reading_date, submitted_by, submitted_source,
      idempotency_key, electricity_meter_id, created_at
    ) values (
      p_property_id, 'electricity_night', v_night, p_reading_date, v_email, v_via,
      p_idempotency_key, v_meter.id, v_now
    )
    returning id into v_night_id;

    select m.day_rate_eur_per_kwh, m.night_rate_eur_per_kwh
      into v_day_rate, v_night_rate
    from public.electricity_legal_month_rate_for(p_reading_date) as m;

    if v_day_rate is not null and v_night_rate is not null then
      perform public.electricity_post_legal_reading_charge(
        v_day_id,
        v_night_id,
        v_day_rate,
        v_night_rate,
        v_email,
        p_idempotency_key
      );
      select c.* into v_charge
      from public.electricity_charges as c
      where c.day_reading_id = v_day_id
      limit 1;
      v_charge_created := exists (
        select 1 from public.electricity_ledger as l
        where l.charge_id = v_charge.id and l.kind = 'charge'
      );
      return query
      select
        v_day_id,
        v_night_id,
        p_property_id,
        p_reading_date,
        v_charge.previous_day,
        v_charge.current_day,
        v_charge.consumption_day,
        v_charge.previous_night,
        v_charge.current_night,
        v_charge.consumption_night,
        v_via,
        v_charge.day_tariff_eur_per_kwh,
        v_charge.night_tariff_eur_per_kwh,
        v_charge.day_amount_eur,
        v_charge.night_amount_eur,
        v_charge.total_amount_eur,
        v_charge_created;
      return;
    end if;

    return query
    select
      v_day_id,
      v_night_id,
      p_property_id,
      p_reading_date,
      v_prev_day,
      v_day,
      v_day - v_prev_day,
      v_prev_night,
      v_night,
      v_night - v_prev_night,
      v_via,
      null::numeric,
      null::numeric,
      null::numeric,
      null::numeric,
      null::numeric,
      false;
    return;
  end if;

  -- Resolve Core tariff only for NEW natural-person operations.
  select r.* into v_resolved
  from public.resolve_utility_tariff('electricity', p_reading_date) as r;

  v_version_id := v_resolved.tariff_version_id;
  v_day_rate := (v_resolved.rates ->> 'day')::numeric;
  v_night_rate := (v_resolved.rates ->> 'night')::numeric;

  insert into public.meter_readings (
    property_id,
    meter_type,
    value,
    reading_date,
    submitted_by,
    submitted_source,
    idempotency_key,
    electricity_meter_id,
    created_at
  )
  values (
    p_property_id,
    'electricity_day',
    v_day,
    p_reading_date,
    v_email,
    v_via,
    p_idempotency_key,
    v_meter.id,
    v_now
  )
  returning id into v_day_id;

  insert into public.meter_readings (
    property_id,
    meter_type,
    value,
    reading_date,
    submitted_by,
    submitted_source,
    idempotency_key,
    electricity_meter_id,
    created_at
  )
  values (
    p_property_id,
    'electricity_night',
    v_night,
    p_reading_date,
    v_email,
    v_via,
    p_idempotency_key,
    v_meter.id,
    v_now
  )
  returning id into v_night_id;

  v_cons_day := v_day - v_prev_day;
  v_cons_night := v_night - v_prev_night;
  v_day_amt := round(v_cons_day * v_day_rate, 2);
  v_night_amt := round(v_cons_night * v_night_rate, 2);
  v_total := v_day_amt + v_night_amt;

  insert into public.electricity_charges (
    property_id,
    day_reading_id,
    night_reading_id,
    reading_date,
    previous_day,
    current_day,
    previous_night,
    current_night,
    tariff_id,
    tariff_version_id,
    day_tariff_eur_per_kwh,
    night_tariff_eur_per_kwh,
    recorded_by_email,
    idempotency_key
  )
  values (
    p_property_id,
    v_day_id,
    v_night_id,
    p_reading_date,
    v_prev_day,
    v_day,
    v_prev_night,
    v_night,
    null,
    v_version_id,
    v_day_rate,
    v_night_rate,
    v_email,
    p_idempotency_key
  )
  returning * into v_charge;

  if v_charge.total_amount_eur > 0 then
    insert into public.electricity_ledger (
      property_id,
      charge_id,
      kind,
      amount_eur,
      note,
      recorded_by_email,
      idempotency_key
    )
    values (
      p_property_id,
      v_charge.id,
      'charge',
      v_charge.total_amount_eur,
      null,
      v_email,
      p_idempotency_key
    );
    v_charge_created := true;
  end if;

  return query
  select
    v_day_id,
    v_night_id,
    p_property_id,
    p_reading_date,
    v_charge.previous_day,
    v_charge.current_day,
    v_charge.consumption_day,
    v_charge.previous_night,
    v_charge.current_night,
    v_charge.consumption_night,
    v_via,
    v_charge.day_tariff_eur_per_kwh,
    v_charge.night_tariff_eur_per_kwh,
    v_charge.day_amount_eur,
    v_charge.night_amount_eur,
    v_charge.total_amount_eur,
    v_charge_created;
end;
$function$
;
