-- Invite register (Auth Admin + accept_property_invite as service_role) needs
-- EXECUTE for service_role. Earlier migrations only granted anon/authenticated.
-- New complex bootstrap must apply this automatically (no manual VPS GRANT).

grant execute on function public.accept_property_invite(text, boolean) to service_role;

-- portal_legal_pre_request for service_role is already granted in
-- 20261130348400_portal_legal_pre_request_service_role_execute.sql
-- (kept idempotent here for fresh stands that only apply this package).
grant execute on function public.portal_legal_pre_request() to service_role;
