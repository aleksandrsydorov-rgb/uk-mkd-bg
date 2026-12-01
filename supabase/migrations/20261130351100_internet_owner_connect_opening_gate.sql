-- Owner «Подключить интернет» must create pending_enable + engineer WO + first charge.
-- Gate internet_opening_is_billing_ready required opening_confirmed_at on an existing
-- subscription, so greenfield connect (no prior inventarisation) always failed inside
-- internet_insert_charge and rolled back the whole request.
--
-- Fix:
-- 1) Block only when inventarisation still needs_initial for this apartment.
-- 2) Owner-initiated connect stamps opening_confirmed_at (explicit new service start).
-- 3) Billing-ready: no needs_initial AND (no sub yet OR opening_confirmed_at set).

begin;

create or replace function public.internet_opening_is_billing_ready(p_property_id bigint)
returns boolean
language sql
stable
security definer
set search_path to public
as $fn$
  select
    not exists (
      select 1
      from public.utility_opening_pending as u
      where u.property_id = p_property_id
        and u.utility = 'internet'
        and u.status = 'needs_initial'
    )
    and (
      not exists (
        select 1
        from public.internet_subscriptions as s
        where s.property_id = p_property_id
      )
      or exists (
        select 1
        from public.internet_subscriptions as s
        where s.property_id = p_property_id
          and s.opening_confirmed_at is not null
      )
    );
$fn$;

revoke all on function public.internet_opening_is_billing_ready(bigint) from public, anon;
grant execute on function public.internet_opening_is_billing_ready(bigint) to authenticated;

create or replace function public.request_internet_connect(
  p_property_id bigint,
  p_idempotency_key uuid default null
)
returns public.internet_subscriptions
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := nullif(btrim(auth.email()), '');
  v_uid uuid := auth.uid();
  v_today date := public.tariff_sofia_today();
  v_sub public.internet_subscriptions%rowtype;
  v_amount numeric;
  v_version_id uuid;
  v_wo uuid;
  v_billing_day smallint;
begin
  if v_uid is null or v_email is null then
    raise exception 'request_internet_connect: not authenticated'
      using errcode = '28000';
  end if;
  if not public.owns_property(p_property_id) then
    raise exception 'request_internet_connect: not allowed'
      using errcode = '42501';
  end if;
  perform public.assert_property_not_service_locked(p_property_id, 'internet');

  -- Soft inventarisation left many apartments in needs_initial (often empty conn).
  -- Owner «Подключить» is an explicit new service start: close the pending card so
  -- internet_insert_charge is not blocked and the enable WO can be created.
  update public.utility_opening_pending as u
     set status = 'confirmed',
         confirmed_at = now(),
         updated_at = now()
   where u.property_id = p_property_id
     and u.utility = 'internet'
     and u.status = 'needs_initial';

  -- Prefer legacy month rate; package_30/day catalogs often omit month.
  select c.amount_eur, c.tariff_version_id
    into v_amount, v_version_id
  from public.compute_internet_monthly_amount(v_today) as c;

  if v_amount is null or v_amount <= 0 or v_version_id is null then
    select
      r.tariff_version_id,
      round(nullif(r.rates ->> 'package_30', '')::numeric, 2)
      into v_version_id, v_amount
    from public.resolve_internet_tariff(v_today) as r;
  end if;

  if v_amount is null or v_amount <= 0 or v_version_id is null then
    raise exception 'No internet tariff configured.'
      using errcode = 'P0002';
  end if;

  v_billing_day := public.internet_billing_day_from_date(v_today);

  select s.* into v_sub
  from public.internet_subscriptions as s
  where s.property_id = p_property_id
  for update;

  if found then
    if v_sub.status in ('pending_enable', 'active', 'pending_disable') then
      raise exception 'request_internet_connect: already connected or pending'
        using errcode = 'P0001';
    end if;
    update public.internet_subscriptions as s
       set status = 'pending_enable',
           period_start = v_today,
           period_end = null,
           pending_days = null,
           disable_reason = null,
           disable_work_order_id = null,
           billing_day = v_billing_day,
           billing_anchor_date = v_today,
           next_charge_on = public.internet_add_one_month(v_today),
           -- Owner connect is an explicit service start → unlock first-month charge.
           opening_confirmed_at = coalesce(s.opening_confirmed_at, now()),
           updated_at = now()
     where s.id = v_sub.id
    returning * into v_sub;
  else
    insert into public.internet_subscriptions (
      property_id, status, period_start, period_end, pending_days,
      billing_day, billing_anchor_date, next_charge_on, opening_confirmed_at
    ) values (
      p_property_id, 'pending_enable', v_today, null, null,
      v_billing_day, v_today, public.internet_add_one_month(v_today), now()
    )
    returning * into v_sub;
  end if;

  perform public.internet_insert_charge(
    p_property_id, null, v_amount, v_version_id,
    'Ежемесячная подписка · ' || to_char(v_today, 'YYYY-MM'),
    v_email, p_idempotency_key
  );

  v_wo := public.internet_create_system_work_order(
    v_sub.id, p_property_id, 'enable', v_uid
  );

  update public.internet_subscriptions as s
     set enable_work_order_id = v_wo,
         updated_at = now()
   where s.id = v_sub.id
  returning * into v_sub;

  return v_sub;
end;
$fn$;

revoke all on function public.request_internet_connect(bigint, uuid) from public;
revoke all on function public.request_internet_connect(bigint, uuid) from anon;
grant execute on function public.request_internet_connect(bigint, uuid) to authenticated;

comment on function public.request_internet_connect(bigint, uuid) is
  'Owner connect: pending_enable + first month charge + engineer enable WO. Stamps opening_confirmed_at and confirms leftover utility_opening_pending.needs_initial so inventarisation gate does not block the enable request.';

commit;
