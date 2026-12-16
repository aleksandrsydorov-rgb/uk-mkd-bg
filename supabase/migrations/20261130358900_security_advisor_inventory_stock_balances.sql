-- Security Advisor: public.inventory_stock_balances (Security Definer View).
-- Idempotent fix for already-installed DBs. Greenfield create in
-- 20261031120000 already uses WITH (security_invoker = true).
-- Does not touch other tables/views/policies.

begin;

alter view public.inventory_stock_balances set (security_invoker = true);

commit;
