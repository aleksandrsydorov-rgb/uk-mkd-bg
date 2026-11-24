-- Project check: portal_legal_pre_request EXECUTE matrix
-- Expect: service_role=true, authenticated=true, anon=true (unchanged by 48400)
-- Run: psql "$DB" -v ON_ERROR_STOP=1 -f scripts/verify-portal-legal-pre-request-grants.sql

do $check$
declare
  v_svc boolean;
  v_auth boolean;
  v_anon boolean;
begin
  if to_regprocedure('public.portal_legal_pre_request()') is null then
    raise exception 'verify failed: public.portal_legal_pre_request() missing';
  end if;

  v_svc := has_function_privilege(
    'service_role',
    'public.portal_legal_pre_request()',
    'EXECUTE'
  );
  v_auth := has_function_privilege(
    'authenticated',
    'public.portal_legal_pre_request()',
    'EXECUTE'
  );
  v_anon := has_function_privilege(
    'anon',
    'public.portal_legal_pre_request()',
    'EXECUTE'
  );

  if v_svc is not true then
    raise exception 'verify failed: service_role lacks EXECUTE on portal_legal_pre_request()';
  end if;
  if v_auth is not true then
    raise exception 'verify failed: authenticated unexpectedly lacks EXECUTE';
  end if;
  if v_anon is not true then
    raise exception 'verify failed: anon unexpectedly lacks EXECUTE';
  end if;

  raise notice 'VERIFY_OK portal_legal_pre_request grants svc=% auth=% anon=%',
    v_svc, v_auth, v_anon;
end;
$check$;
