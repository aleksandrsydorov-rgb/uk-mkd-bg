-- History of approved legal-entity electricity month rates (for Тарифы → История).

CREATE OR REPLACE FUNCTION public.admin_list_electricity_legal_month_rates(
  p_limit integer DEFAULT 50
)
RETURNS TABLE(
  id uuid,
  billing_year integer,
  billing_month integer,
  day_rate_eur_per_kwh numeric,
  night_rate_eur_per_kwh numeric,
  approved_at timestamptz,
  approved_by_email text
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
    r.id,
    r.billing_year,
    r.billing_month,
    r.day_rate_eur_per_kwh,
    r.night_rate_eur_per_kwh,
    r.approved_at,
    r.approved_by_email
  FROM public.electricity_legal_month_rates AS r
  ORDER BY r.billing_year DESC, r.billing_month DESC, r.approved_at DESC
  LIMIT v_limit;
END;
$fn$;

COMMENT ON FUNCTION public.admin_list_electricity_legal_month_rates(integer) IS
  'Staff: approved legal-entity electricity month rates, newest first.';

REVOKE ALL ON FUNCTION public.admin_list_electricity_legal_month_rates(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_electricity_legal_month_rates(integer) TO authenticated;
