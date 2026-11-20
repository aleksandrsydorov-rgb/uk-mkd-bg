-- Safe checks: privilege + RLS with ROLLBACK. No real transfer approve / no email.

\echo '=== 1) Table privileges for authenticated ==='
SELECT
  has_table_privilege('authenticated', 'public.building_documents', 'SELECT') AS sel,
  has_table_privilege('authenticated', 'public.building_documents', 'INSERT') AS ins,
  has_table_privilege('authenticated', 'public.building_documents', 'UPDATE') AS upd,
  has_table_privilege('authenticated', 'public.building_documents', 'DELETE') AS del;

\echo '=== 2) Non-staff authenticated INSERT must fail RLS (ROLLBACK) ==='
BEGIN;
DO $$
DECLARE
  v_ok boolean := false;
  v_msg text;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000099', true);
  PERFORM set_config('request.jwt.claim.email', 'nobody-nonstaff@example.invalid', true);
  PERFORM set_config(
    'request.jwt.claims',
    '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000099","email":"nobody-nonstaff@example.invalid"}',
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';

  BEGIN
    INSERT INTO public.building_documents (
      id, category, title, storage_path, status, created_by_email
    ) VALUES (
      'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1',
      'other',
      'ROLLBACK probe nonstaff',
      'documents/probe-nonstaff-rollback.pdf',
      'draft',
      'nobody-nonstaff@example.invalid'
    );
    v_ok := true;
  EXCEPTION WHEN OTHERS THEN
    v_msg := SQLERRM;
    RAISE NOTICE 'nonstaff_insert_blocked: %', v_msg;
  END;

  IF v_ok THEN
    RAISE EXCEPTION 'FAIL: non-staff insert was allowed';
  END IF;
END $$;
ROLLBACK;

\echo '=== 3) Admin staff INSERT allowed then ROLLBACK (no persist) ==='
BEGIN;
DO $$
DECLARE
  v_uid uuid := '41fb7be1-8355-412d-af12-3f38655a5f5b';
  v_email text := 'admin@e2e.local';
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
  PERFORM set_config('request.jwt.claim.email', v_email, true);
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_uid::text, 'email', v_email)::text,
    true
  );
  EXECUTE 'SET LOCAL ROLE authenticated';

  IF NOT public.can_manage_building_governance() THEN
    RAISE EXCEPTION 'FAIL: admin probe cannot_manage_building_governance';
  END IF;

  INSERT INTO public.building_documents (
    id, category, title, storage_path, status, created_by_email
  ) VALUES (
    'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2',
    'other',
    'ROLLBACK probe admin',
    'documents/probe-admin-rollback.pdf',
    'draft',
    v_email
  );

  RAISE NOTICE 'admin_insert_ok_in_txn';
END $$;
ROLLBACK;

\echo '=== 4) Transfer #2 still pending; Book owner email snapshot ==='
SELECT id, status, supporting_document_path, decided_at
FROM public.owner_transfers WHERE id = 2;

SELECT email, first_name, last_name
FROM public.property_registry_people
WHERE property_id = 16 AND nullif(btrim(coalesce(email, '')), '') IS NOT NULL
ORDER BY id;

\echo '=== 5) Probe rows must not exist after ROLLBACK ==='
SELECT count(*) AS leftover_probe_docs
FROM public.building_documents
WHERE id IN (
  'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee1'::uuid,
  'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeee2'::uuid
);

\echo '=== 6) Message mapper unit (JS side covered separately); SQL sanity done ==='
SELECT public.has_staff_role('администрация') AS staff_as_postgres_role_false_expected;
