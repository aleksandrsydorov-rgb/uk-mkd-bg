-- Production fix (verified manually): service_role (sb_secret) must EXECUTE
-- public.portal_legal_pre_request() so PostgREST db-pre-request allows REST
-- access (e.g. /rest/v1/email_outbox). Without it: HTTP 403 / SQLSTATE 42501
-- "permission denied for function portal_legal_pre_request".
--
-- Function body already returns early for jwt_role service_role / anon
-- (see 20261130339800). Prior grants covered anon + authenticated (+ authenticator)
-- but omitted service_role.
--
-- Idempotent: GRANT EXECUTE is a no-op when already present.
-- Does NOT grant or revoke anon / authenticated.

begin;

grant execute on function public.portal_legal_pre_request() to service_role;

commit;
