-- Security Advisor: inventory_stock_balances (Security Definer View),
-- internet_paid_periods + support_fee_assessment_terms_history (RLS Disabled in Public).
-- Idempotent hardening for already-installed DBs. Greenfield also gets the same
-- rules from patched creating migrations; this file remains the safe apply path.

begin;

-- ---------------------------------------------------------------------------
-- 1) inventory_stock_balances: run as invoker so underlying RLS applies.
-- ---------------------------------------------------------------------------
create or replace view public.inventory_stock_balances
with (security_invoker = true) as
select
  s.id as stock_item_id,
  s.sku_code,
  s.name,
  s.unit_code,
  s.ownership_kind,
  public.inventory_stock_on_hand(s.id) as qty_on_hand,
  s.min_qty,
  s.default_location_id,
  s.active
from public.inventory_stock_items as s;

revoke all on table public.inventory_stock_balances from public, anon, authenticated;
grant select on table public.inventory_stock_balances to authenticated;

-- ---------------------------------------------------------------------------
-- 2) internet_paid_periods: RLS + select mirror of internet_subscriptions.
-- Writes stay on SECURITY DEFINER RPCs / service_role.
-- ---------------------------------------------------------------------------
alter table public.internet_paid_periods enable row level security;

revoke all on table public.internet_paid_periods from public;
revoke all on table public.internet_paid_periods from anon;
revoke all on table public.internet_paid_periods from authenticated;

grant select on table public.internet_paid_periods to authenticated;

drop policy if exists internet_paid_periods_select on public.internet_paid_periods;
create policy internet_paid_periods_select on public.internet_paid_periods
  for select to authenticated
  using (
    public.owns_property(property_id)
    or public.has_staff_role('администрация')
    or public.has_staff_role('бухгалтер')
  );

-- ---------------------------------------------------------------------------
-- 3) support_fee_assessment_terms_history: staff-only select (no allow-all).
-- App has no client reads; SECURITY DEFINER terms RPCs keep writing.
-- ---------------------------------------------------------------------------
alter table public.support_fee_assessment_terms_history enable row level security;

revoke all on table public.support_fee_assessment_terms_history from public;
revoke all on table public.support_fee_assessment_terms_history from anon;
revoke all on table public.support_fee_assessment_terms_history from authenticated;

grant select on table public.support_fee_assessment_terms_history to authenticated;

drop policy if exists support_fee_assessment_terms_history_select
  on public.support_fee_assessment_terms_history;
create policy support_fee_assessment_terms_history_select
  on public.support_fee_assessment_terms_history
  for select to authenticated
  using (
    public.has_staff_role('администрация')
    or public.has_staff_role('бухгалтер')
  );

commit;
