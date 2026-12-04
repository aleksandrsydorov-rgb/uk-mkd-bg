-- Electricity charge path follows meter.billing_subject only.
-- Ownership composition (физ/юр on the apartment) is not used for tariff selection.

CREATE OR REPLACE FUNCTION public.electricity_billing_path(
  p_meter_id uuid,
  p_property_id bigint,
  p_as_of date DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_subject text;
BEGIN
  -- p_property_id / p_as_of kept for signature compatibility; unused.
  IF p_meter_id IS NULL THEN
    RETURN 'natural';
  END IF;

  SELECT m.billing_subject
    INTO v_subject
  FROM public.electricity_meters AS m
  WHERE m.id = p_meter_id;

  IF v_subject = 'legal' THEN
    RETURN 'legal';
  END IF;

  RETURN 'natural';
END;
$fn$;

COMMENT ON FUNCTION public.electricity_billing_path(uuid, bigint, date) IS
  'Charge path from electricity_meters.billing_subject only (natural|legal). Ownership is ignored.';

-- New meters default to natural; staff sets legal on the meter when needed.
CREATE OR REPLACE FUNCTION public.electricity_meters_billing_subject_bi()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
BEGIN
  IF NEW.billing_subject IS NULL OR NEW.billing_subject NOT IN ('natural', 'legal') THEN
    NEW.billing_subject := 'natural';
  END IF;
  RETURN NEW;
END;
$fn$;

ALTER TABLE public.electricity_meters
  ALTER COLUMN billing_subject SET DEFAULT 'natural';

-- Pending legal queue: only meters with billing_subject = legal (uncharged pairs).
CREATE OR REPLACE FUNCTION public.admin_list_pending_electricity_readings()
RETURNS TABLE(
  day_reading_id bigint,
  night_reading_id bigint,
  property_id bigint,
  apartment_number text,
  meter_number text,
  reading_date date,
  previous_day numeric,
  previous_day_date date,
  current_day numeric,
  previous_night numeric,
  previous_night_date date,
  current_night numeric,
  consumption_day numeric,
  consumption_night numeric,
  composition text,
  block_reason text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $BODY$
BEGIN
  IF nullif(btrim(auth.email()), '') IS NULL THEN
    RAISE EXCEPTION 'Not authorized.';
  END IF;
  IF NOT public.has_staff_role('администрация')
     AND NOT public.has_staff_role('инженер')
     AND NOT public.has_staff_role('бухгалтер') THEN
    RAISE EXCEPTION 'Not authorized.';
  END IF;

  RETURN QUERY
  SELECT
    d.id,
    n.id,
    d.property_id,
    p.apartment_number,
    m.meter_number,
    d.reading_date,
    day_base.previous_value,
    day_base.previous_date,
    d.value,
    night_base.previous_value,
    night_base.previous_date,
    n.value,
    d.value - day_base.previous_value,
    n.value - night_base.previous_value,
    'legal'::text,
    NULL::text
  FROM public.meter_readings AS d
  JOIN public.meter_readings AS n
    ON n.idempotency_key = d.idempotency_key
   AND n.meter_type = 'electricity_night'
   AND n.property_id = d.property_id
   AND n.electricity_meter_id IS NOT DISTINCT FROM d.electricity_meter_id
  JOIN public.properties AS p
    ON p.id = d.property_id
  JOIN public.electricity_meters AS m
    ON m.id = d.electricity_meter_id
   AND m.billing_subject = 'legal'
  CROSS JOIN LATERAL public.electricity_register_baseline(d.id) AS day_base
  CROSS JOIN LATERAL public.electricity_register_baseline(n.id) AS night_base
  WHERE d.meter_type = 'electricity_day'
    AND coalesce(d.status, 'active') = 'active'
    AND coalesce(n.status, 'active') = 'active'
    AND coalesce(d.reading_kind, 'operational') IS DISTINCT FROM 'opening'
    AND coalesce(n.reading_kind, 'operational') IS DISTINCT FROM 'opening'
    AND NOT EXISTS (
      SELECT 1
      FROM public.electricity_charges AS c
      WHERE c.day_reading_id = d.id
         OR c.night_reading_id = n.id
    )
  ORDER BY d.reading_date, p.apartment_number, d.id;
END;
$BODY$;

REVOKE ALL ON FUNCTION public.admin_list_pending_electricity_readings() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_pending_electricity_readings() TO authenticated;
