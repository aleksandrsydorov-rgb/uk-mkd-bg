-- Allow correcting an approved legal month rate with a required reason.
-- Existing charges keep their snapshotted rates; only the month snapshot changes.

CREATE TABLE IF NOT EXISTS public.electricity_legal_month_rate_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  billing_year integer NOT NULL
    CHECK (billing_year >= 2000 AND billing_year <= 2100),
  billing_month integer NOT NULL
    CHECK (billing_month >= 1 AND billing_month <= 12),
  day_rate_eur_per_kwh numeric(12, 6) NOT NULL
    CHECK (day_rate_eur_per_kwh >= 0),
  night_rate_eur_per_kwh numeric(12, 6) NOT NULL
    CHECK (night_rate_eur_per_kwh >= 0),
  event_kind text NOT NULL
    CHECK (event_kind IN ('approve', 'correct')),
  reason text,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  recorded_by_email text NOT NULL,
  CONSTRAINT electricity_legal_month_rate_history_reason_check
    CHECK (
      event_kind <> 'correct'
      OR nullif(btrim(coalesce(reason, '')), '') IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS electricity_legal_month_rate_history_period_idx
  ON public.electricity_legal_month_rate_history (billing_year DESC, billing_month DESC, recorded_at DESC);

ALTER TABLE public.electricity_legal_month_rate_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.electricity_legal_month_rate_history FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.electricity_legal_month_rate_history TO service_role;

-- Backfill initial approve events from current snapshots (idempotent by period+kind+rates).
INSERT INTO public.electricity_legal_month_rate_history (
  billing_year,
  billing_month,
  day_rate_eur_per_kwh,
  night_rate_eur_per_kwh,
  event_kind,
  reason,
  recorded_at,
  recorded_by_email
)
SELECT
  r.billing_year,
  r.billing_month,
  r.day_rate_eur_per_kwh,
  r.night_rate_eur_per_kwh,
  'approve',
  NULL,
  r.approved_at,
  r.approved_by_email
FROM public.electricity_legal_month_rates AS r
WHERE NOT EXISTS (
  SELECT 1
  FROM public.electricity_legal_month_rate_history AS h
  WHERE h.billing_year = r.billing_year
    AND h.billing_month = r.billing_month
    AND h.event_kind = 'approve'
);

-- Patch approve: write history on first insert.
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
  v_pending_left integer := 0;
  v_inserted boolean := false;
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
      RAISE EXCEPTION 'electricity: legal month rates are locked until next month; use correct with reason'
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
    v_inserted := true;

    INSERT INTO public.electricity_legal_month_rate_history (
      billing_year,
      billing_month,
      day_rate_eur_per_kwh,
      night_rate_eur_per_kwh,
      event_kind,
      reason,
      recorded_at,
      recorded_by_email
    ) VALUES (
      v_existing.billing_year,
      v_existing.billing_month,
      v_existing.day_rate_eur_per_kwh,
      v_existing.night_rate_eur_per_kwh,
      'approve',
      NULL,
      v_existing.approved_at,
      v_email
    );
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

CREATE OR REPLACE FUNCTION public.admin_correct_electricity_legal_month_rate(
  p_day_rate numeric,
  p_night_rate numeric,
  p_reason text,
  p_year integer DEFAULT NULL,
  p_month integer DEFAULT NULL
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
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_existing public.electricity_legal_month_rates%ROWTYPE;
  v_row record;
  v_charged integer := 0;
  v_pending_left integer := 0;
  v_now timestamptz := now();
BEGIN
  PERFORM public.assert_building_module_workplace_ready('electricity');

  v_email := nullif(btrim(auth.email()), '');
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'Not authorized.' USING errcode = '28000';
  END IF;
  IF NOT public.electricity_can_approve_legal_month() THEN
    RAISE EXCEPTION 'Not authorized.' USING errcode = '42501';
  END IF;

  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'electricity: correction reason required'
      USING errcode = '22023';
  END IF;

  v_day_rate := public.electricity_assert_rate(p_day_rate);
  v_night_rate := public.electricity_assert_rate(p_night_rate);

  SELECT r.*
    INTO v_existing
  FROM public.electricity_legal_month_rates AS r
  WHERE r.billing_year = v_year
    AND r.billing_month = v_month
  FOR UPDATE;

  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'electricity: month rate not approved yet'
      USING errcode = 'P0002';
  END IF;

  IF v_existing.day_rate_eur_per_kwh IS NOT DISTINCT FROM v_day_rate
     AND v_existing.night_rate_eur_per_kwh IS NOT DISTINCT FROM v_night_rate THEN
    RAISE EXCEPTION 'electricity: rates unchanged'
      USING errcode = '22023';
  END IF;

  UPDATE public.electricity_legal_month_rates AS r
     SET day_rate_eur_per_kwh = v_day_rate,
         night_rate_eur_per_kwh = v_night_rate,
         approved_at = v_now,
         approved_by_email = v_email
   WHERE r.id = v_existing.id
  RETURNING * INTO v_existing;

  INSERT INTO public.electricity_legal_month_rate_history (
    billing_year,
    billing_month,
    day_rate_eur_per_kwh,
    night_rate_eur_per_kwh,
    event_kind,
    reason,
    recorded_at,
    recorded_by_email
  ) VALUES (
    v_existing.billing_year,
    v_existing.billing_month,
    v_existing.day_rate_eur_per_kwh,
    v_existing.night_rate_eur_per_kwh,
    'correct',
    v_reason,
    v_now,
    v_email
  );

  -- Charge any still-pending legal readings for this month at the corrected rates.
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

COMMENT ON FUNCTION public.admin_correct_electricity_legal_month_rate(numeric, numeric, text, integer, integer) IS
  'Staff: correct approved legal month rates with required reason. Does not rewrite existing charges.';

REVOKE ALL ON FUNCTION public.admin_correct_electricity_legal_month_rate(numeric, numeric, text, integer, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_correct_electricity_legal_month_rate(numeric, numeric, text, integer, integer)
  TO authenticated;

-- History list: events (approve + correct), newest first.
DROP FUNCTION IF EXISTS public.admin_list_electricity_legal_month_rates(integer);

CREATE FUNCTION public.admin_list_electricity_legal_month_rates(
  p_limit integer DEFAULT 50
)
RETURNS TABLE(
  id uuid,
  billing_year integer,
  billing_month integer,
  day_rate_eur_per_kwh numeric,
  night_rate_eur_per_kwh numeric,
  approved_at timestamptz,
  approved_by_email text,
  event_kind text,
  reason text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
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

  RETURN QUERY
  SELECT
    h.id,
    h.billing_year,
    h.billing_month,
    h.day_rate_eur_per_kwh,
    h.night_rate_eur_per_kwh,
    h.recorded_at,
    h.recorded_by_email,
    h.event_kind,
    h.reason
  FROM public.electricity_legal_month_rate_history AS h
  ORDER BY h.recorded_at DESC, h.billing_year DESC, h.billing_month DESC
  LIMIT v_limit;
END;
$fn$;

COMMENT ON FUNCTION public.admin_list_electricity_legal_month_rates(integer) IS
  'Staff: legal-entity electricity month rate events (approve/correct), newest first.';

REVOKE ALL ON FUNCTION public.admin_list_electricity_legal_month_rates(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_electricity_legal_month_rates(integer) TO authenticated;
