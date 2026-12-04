-- AMADEUS 11 — list_tariffs: expose legal-subject rates alongside natural.
-- Publish already stores natural+legal; the list RPC previously returned natural only,
-- so Admin «Тарифы» could not show a legal electricity (or other) rate block.

DROP FUNCTION IF EXISTS public.list_tariffs(text, boolean, integer);

CREATE OR REPLACE FUNCTION public.list_tariffs(
  p_module_key text default null,
  p_active_only boolean default true,
  p_limit integer default 50
)
RETURNS TABLE (
  tariff_id uuid,
  tariff_key text,
  module_key text,
  default_name text,
  unit_code text,
  currency text,
  calculation_type text,
  billing_period text,
  application_basis text,
  governance_type text,
  component_keys text[],
  active boolean,
  current_version_id uuid,
  current_valid_from date,
  current_rates jsonb,
  current_basis_type text,
  current_basis_note text,
  current_basis_date date,
  current_published_at timestamptz,
  current_legacy_author text,
  nearest_future_version_id uuid,
  nearest_future_valid_from date,
  nearest_future_rates jsonb,
  nearest_future_basis_type text,
  nearest_future_basis_note text,
  nearest_future_basis_date date,
  nearest_future_published_at timestamptz,
  current_rates_legal jsonb,
  nearest_future_rates_legal jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_limit integer;
  v_today date := public.tariff_sofia_today();
  v_year_start date := make_date(extract(year from public.tariff_sofia_today())::int, 1, 1);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'list_tariffs: not authenticated' USING errcode = '28000';
  END IF;
  IF NOT public.tariff_can_view() THEN
    RAISE EXCEPTION 'list_tariffs: not allowed' USING errcode = '42501';
  END IF;

  v_limit := least(greatest(coalesce(p_limit, 50), 1), 100);

  RETURN QUERY
  SELECT
    c.id,
    c.tariff_key,
    c.module_key,
    c.default_name,
    c.unit_code,
    c.currency,
    c.calculation_type,
    c.billing_period,
    c.application_basis,
    c.governance_type,
    c.component_keys,
    c.active,
    cur.id,
    cur.valid_from,
    CASE WHEN cur.id IS NULL THEN NULL ELSE public.tariff_rates_json(cur.id, 'natural') END,
    cur.basis_type,
    cur.basis_note,
    cur.basis_date,
    cur.published_at,
    cur.legacy_author,
    fut.id,
    fut.valid_from,
    CASE WHEN fut.id IS NULL THEN NULL ELSE public.tariff_rates_json(fut.id, 'natural') END,
    fut.basis_type,
    fut.basis_note,
    fut.basis_date,
    fut.published_at,
    CASE WHEN cur.id IS NULL THEN NULL ELSE public.tariff_rates_json(cur.id, 'legal') END,
    CASE WHEN fut.id IS NULL THEN NULL ELSE public.tariff_rates_json(fut.id, 'legal') END
  FROM public.tariff_catalog AS c
  LEFT JOIN LATERAL (
    SELECT tv.*
    FROM public.tariff_versions AS tv
    WHERE tv.tariff_id = c.id
      AND tv.status = 'published'
      AND tv.id = CASE
        WHEN c.application_basis = 'billing_year' THEN public.tariff_version_for_billing_year(
          c.id,
          extract(year from v_today)::integer
        )
        ELSE (
          SELECT tv2.id
          FROM public.tariff_versions AS tv2
          WHERE tv2.tariff_id = c.id
            AND tv2.status = 'published'
            AND tv2.cancelled_at IS NULL
            AND tv2.valid_from <= v_today
          ORDER BY tv2.valid_from DESC, tv2.id DESC
          LIMIT 1
        )
      END
  ) AS cur ON TRUE
  LEFT JOIN LATERAL (
    SELECT tv.*
    FROM public.tariff_versions AS tv
    WHERE tv.tariff_id = c.id
      AND tv.status = 'published'
      AND tv.valid_from > coalesce(
        cur.valid_from,
        CASE
          WHEN c.application_basis = 'billing_year' THEN v_year_start
          ELSE v_today
        END
      )
    ORDER BY tv.valid_from ASC, tv.id ASC
    LIMIT 1
  ) AS fut ON TRUE
  WHERE (p_module_key IS NULL OR c.module_key = btrim(p_module_key))
    AND (NOT coalesce(p_active_only, true) OR c.active IS TRUE)
  ORDER BY c.module_key, c.tariff_key
  LIMIT v_limit;
END;
$fn$;

REVOKE ALL ON FUNCTION public.list_tariffs(text, boolean, integer) FROM public;
REVOKE EXECUTE ON FUNCTION public.list_tariffs(text, boolean, integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.list_tariffs(text, boolean, integer) TO authenticated;
