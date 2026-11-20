-- ROLLBACK / read-only checks after tighten migration. No real approve.

\echo '=== Privileges authenticated (expect SELECT, INSERT, DELETE; no UPDATE) ==='
SELECT
  has_table_privilege('authenticated', 'public.building_documents', 'SELECT') AS sel,
  has_table_privilege('authenticated', 'public.building_documents', 'INSERT') AS ins,
  has_table_privilege('authenticated', 'public.building_documents', 'UPDATE') AS upd,
  has_table_privilege('authenticated', 'public.building_documents', 'DELETE') AS del;

\echo '=== Policies ==='
SELECT polname, polcmd
FROM pg_policy
WHERE polrelid = 'public.building_documents'::regclass
ORDER BY polname;

\echo '=== Non-staff INSERT blocked (ROLLBACK) ==='
BEGIN;
DO $$
DECLARE v_ok boolean := false; v_msg text;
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
    INSERT INTO public.building_documents (id, category, title, storage_path, status)
    VALUES ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', 'other', 'probe', 'documents/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1.pdf', 'draft');
    v_ok := true;
  EXCEPTION WHEN OTHERS THEN
    v_msg := SQLERRM;
    RAISE NOTICE 'nonstaff_blocked: %', v_msg;
  END;
  IF v_ok THEN RAISE EXCEPTION 'FAIL non-staff insert allowed'; END IF;
END $$;
ROLLBACK;

\echo '=== Admin INSERT + cleanup RPC then ROLLBACK ==='
BEGIN;
DO $$
DECLARE
  v_uid uuid := '41fb7be1-8355-412d-af12-3f38655a5f5b';
  v_email text := 'admin@e2e.local';
  v_id uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
  v_path text := 'documents/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2.pdf';
  v_res jsonb;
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
    RAISE EXCEPTION 'admin governance false';
  END IF;

  INSERT INTO public.building_documents (id, category, title, storage_path, status, created_by_email)
  VALUES (v_id, 'other', 'cleanup probe', v_path, 'draft', v_email);

  -- Simulate a linked transfer path: cleanup must refuse
  -- (use a temp path that we mark via owner_transfers would need real row — instead
  -- call cleanup on unlinked draft and expect deleted_doc true / storage_safe_to_remove
  -- depending on storage presence).
  v_res := public.admin_cleanup_unlinked_building_document_attempt(v_id, v_path);
  IF coalesce((v_res->>'ok')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'cleanup failed: %', v_res;
  END IF;
  IF coalesce((v_res->>'deleted_doc')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'expected deleted_doc: %', v_res;
  END IF;
  RAISE NOTICE 'cleanup_ok: %', v_res;
END $$;
ROLLBACK;

\echo '=== Referenced path must not be cleaned (ROLLBACK) ==='
BEGIN;
DO $$
DECLARE
  v_uid uuid := '41fb7be1-8355-412d-af12-3f38655a5f5b';
  v_email text := 'admin@e2e.local';
  v_id uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';
  v_path text := 'documents/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3.pdf';
  v_res jsonb;
  v_tr bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  PERFORM set_config('request.jwt.claim.sub', v_uid::text, true);
  PERFORM set_config('request.jwt.claim.email', v_email, true);
  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('role', 'authenticated', 'sub', v_uid::text, 'email', v_email)::text,
    true
  );

  -- Insert as postgres (bypass RLS) a draft + point transfer #2 path temporarily inside txn
  INSERT INTO public.building_documents (id, category, title, storage_path, status, created_by_email)
  VALUES (v_id, 'other', 'linked probe', v_path, 'draft', v_email);

  UPDATE public.owner_transfers
  SET supporting_document_path = v_path
  WHERE id = 2
  RETURNING id INTO v_tr;

  IF v_tr IS NULL THEN
    RAISE EXCEPTION 'transfer 2 missing';
  END IF;

  EXECUTE 'SET LOCAL ROLE authenticated';
  v_res := public.admin_cleanup_unlinked_building_document_attempt(v_id, v_path);
  IF (v_res->>'reason') IS DISTINCT FROM 'referenced' THEN
    RAISE EXCEPTION 'expected referenced, got %', v_res;
  END IF;
  IF EXISTS (SELECT 1 FROM public.building_documents WHERE id = v_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'referenced draft was deleted';
  END IF;
  RAISE NOTICE 'referenced_refused: %', v_res;
END $$;
ROLLBACK;

\echo '=== Transfer #2 unchanged; orphan gone ==='
SELECT id, status, supporting_document_path, decided_at FROM public.owner_transfers WHERE id = 2;
SELECT count(*) AS orphan_left FROM storage.objects
WHERE name = 'documents/1e4f6786-5053-4560-b818-92a2fa73e818.pdf';
SELECT email, first_name, last_name FROM public.property_registry_people
WHERE property_id = 16 AND nullif(btrim(coalesce(email,'')),'') IS NOT NULL;
