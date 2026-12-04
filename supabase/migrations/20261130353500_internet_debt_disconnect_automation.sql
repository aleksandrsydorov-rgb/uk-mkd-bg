-- Internet: auto debt disconnect after 2 Sofia calendar days overdue;
-- payment settles open debt-disable WO → stay active; inactive + settled → enable WO.

begin;

create or replace function public.internet_ledger_balance_eur(p_property_id bigint)
returns numeric
language sql
stable
security definer
set search_path = ''
as $fn$
  select round(coalesce(sum(
    case
      when l.kind in ('charge', 'adjustment_debit', 'opening_debit') then l.amount_eur
      when l.kind in ('payment', 'adjustment_credit', 'opening_credit') then -l.amount_eur
      else 0
    end
  ), 0), 2)
  from public.internet_ledger as l
  where l.property_id = p_property_id;
$fn$;

revoke all on function public.internet_ledger_balance_eur(bigint) from public, anon;
grant execute on function public.internet_ledger_balance_eur(bigint) to authenticated, service_role;

-- Overdue: positive balance and at least one debit aged >= p_grace_days (Sofia).
create or replace function public.internet_debt_overdue_by_days(
  p_property_id bigint,
  p_grace_days integer default 2
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_today date := public.tariff_sofia_today();
  v_grace integer := greatest(0, coalesce(p_grace_days, 2));
  v_bal numeric;
  v_oldest date;
begin
  v_bal := public.internet_ledger_balance_eur(p_property_id);
  if coalesce(v_bal, 0) <= 0 then
    return false;
  end if;

  select min((timezone('Europe/Sofia', l.created_at))::date)
    into v_oldest
  from public.internet_ledger as l
  where l.property_id = p_property_id
    and l.kind in ('charge', 'adjustment_debit', 'opening_debit');

  if v_oldest is null then
    return false;
  end if;

  return v_today >= (v_oldest + v_grace);
end;
$fn$;

revoke all on function public.internet_debt_overdue_by_days(bigint, integer) from public, anon;
grant execute on function public.internet_debt_overdue_by_days(bigint, integer) to authenticated, service_role;

create or replace function public.internet_system_disconnect_for_debt(
  p_property_id bigint,
  p_actor uuid default '00000000-0000-0000-0000-000000000001'::uuid
)
returns public.internet_subscriptions
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_sub public.internet_subscriptions%rowtype;
  v_wo uuid;
  v_actor uuid := coalesce(p_actor, '00000000-0000-0000-0000-000000000001'::uuid);
begin
  select s.* into v_sub
  from public.internet_subscriptions as s
  where s.property_id = p_property_id
  for update;

  if not found then
    raise exception 'internet_system_disconnect_for_debt: not found'
      using errcode = 'P0002';
  end if;

  -- Idempotent: already queued for debt disconnect with open WO.
  if v_sub.status = 'pending_disable'
     and v_sub.disable_reason = 'debt'
     and v_sub.disable_work_order_id is not null then
    if exists (
      select 1
      from public.work_orders as wo
      where wo.id = v_sub.disable_work_order_id
        and wo.status in ('open', 'in_progress')
    ) then
      return v_sub;
    end if;
  end if;

  if v_sub.status is distinct from 'active' then
    raise exception 'internet_system_disconnect_for_debt: not active'
      using errcode = 'P0001';
  end if;

  v_wo := public.internet_create_system_work_order(
    v_sub.id, p_property_id, 'disable', v_actor
  );

  update public.internet_subscriptions as s
     set status = 'pending_disable',
         disable_reason = 'debt',
         disable_work_order_id = v_wo,
         next_charge_on = null,
         updated_at = now()
   where s.id = v_sub.id
  returning * into v_sub;

  return v_sub;
end;
$fn$;

revoke all on function public.internet_system_disconnect_for_debt(bigint, uuid) from public, anon;
grant execute on function public.internet_system_disconnect_for_debt(bigint, uuid) to service_role;

create or replace function public.admin_internet_disconnect_debt(p_property_id bigint)
returns public.internet_subscriptions
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'admin_internet_disconnect_debt: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role('администрация')
     and not public.has_staff_role('бухгалтер') then
    raise exception 'admin_internet_disconnect_debt: not allowed'
      using errcode = '42501';
  end if;

  return public.internet_system_disconnect_for_debt(p_property_id, v_uid);
end;
$fn$;

revoke all on function public.admin_internet_disconnect_debt(bigint) from public, anon;
grant execute on function public.admin_internet_disconnect_debt(bigint) to authenticated;

-- Cancel unexecuted debt-disable WO and restore active service.
create or replace function public.internet_system_cancel_debt_disable_wo(
  p_property_id bigint,
  p_actor uuid default '00000000-0000-0000-0000-000000000001'::uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_sub public.internet_subscriptions%rowtype;
  v_wo public.work_orders%rowtype;
  v_next date;
  v_actor uuid := coalesce(p_actor, '00000000-0000-0000-0000-000000000001'::uuid);
begin
  select s.* into v_sub
  from public.internet_subscriptions as s
  where s.property_id = p_property_id
  for update;

  if not found then
    return false;
  end if;

  if v_sub.status is distinct from 'pending_disable'
     or v_sub.disable_reason is distinct from 'debt'
     or v_sub.disable_work_order_id is null then
    return false;
  end if;

  select wo.* into v_wo
  from public.work_orders as wo
  where wo.id = v_sub.disable_work_order_id
  for update;

  if not found or v_wo.status not in ('open', 'in_progress') then
    return false;
  end if;

  update public.work_orders as wo
     set status = 'cancelled',
         updated_at = now(),
         updated_by = v_actor
   where wo.id = v_wo.id;

  v_next := v_sub.next_charge_on;
  if v_next is null and v_sub.billing_anchor_date is not null then
    v_next := public.internet_add_one_month(v_sub.billing_anchor_date);
  end if;

  update public.internet_subscriptions as s
     set status = 'active',
         disable_reason = null,
         disable_work_order_id = null,
         next_charge_on = v_next,
         updated_at = now()
   where s.id = v_sub.id;

  return true;
end;
$fn$;

revoke all on function public.internet_system_cancel_debt_disable_wo(bigint, uuid) from public, anon;
grant execute on function public.internet_system_cancel_debt_disable_wo(bigint, uuid) to service_role;

-- After full settlement while inactive: queue enable WO (no new charge).
create or replace function public.internet_system_enable_on_payment(
  p_property_id bigint,
  p_actor uuid default '00000000-0000-0000-0000-000000000001'::uuid
)
returns public.internet_subscriptions
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_sub public.internet_subscriptions%rowtype;
  v_wo uuid;
  v_actor uuid := coalesce(p_actor, '00000000-0000-0000-0000-000000000001'::uuid);
begin
  select s.* into v_sub
  from public.internet_subscriptions as s
  where s.property_id = p_property_id
  for update;

  if not found then
    raise exception 'internet_system_enable_on_payment: not found'
      using errcode = 'P0002';
  end if;

  if v_sub.status = 'pending_enable'
     and v_sub.enable_work_order_id is not null
     and exists (
       select 1 from public.work_orders as wo
       where wo.id = v_sub.enable_work_order_id
         and wo.status in ('open', 'in_progress')
     ) then
    return v_sub;
  end if;

  if v_sub.status is distinct from 'inactive' then
    raise exception 'internet_system_enable_on_payment: not inactive'
      using errcode = 'P0001';
  end if;

  v_wo := public.internet_create_system_work_order(
    v_sub.id, p_property_id, 'enable', v_actor
  );

  update public.internet_subscriptions as s
     set status = 'pending_enable',
         enable_work_order_id = v_wo,
         disable_reason = null,
         disable_work_order_id = null,
         updated_at = now()
   where s.id = v_sub.id
  returning * into v_sub;

  return v_sub;
end;
$fn$;

revoke all on function public.internet_system_enable_on_payment(bigint, uuid) from public, anon;
grant execute on function public.internet_system_enable_on_payment(bigint, uuid) to service_role;

create or replace function public.internet_after_payment_work_orders(p_property_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_sub public.internet_subscriptions%rowtype;
  v_bal numeric;
  v_cancelled boolean := false;
  v_enabled boolean := false;
  v_system uuid := '00000000-0000-0000-0000-000000000001'::uuid;
begin
  v_bal := public.internet_ledger_balance_eur(p_property_id);
  if coalesce(v_bal, 0) > 0 then
    return jsonb_build_object(
      'balance_eur', v_bal,
      'cancelled_debt_disable', false,
      'enabled_on_payment', false
    );
  end if;

  select s.* into v_sub
  from public.internet_subscriptions as s
  where s.property_id = p_property_id
  for update;

  if not found then
    return jsonb_build_object(
      'balance_eur', v_bal,
      'cancelled_debt_disable', false,
      'enabled_on_payment', false
    );
  end if;

  if v_sub.status = 'pending_disable' and v_sub.disable_reason = 'debt' then
    v_cancelled := public.internet_system_cancel_debt_disable_wo(p_property_id, v_system);
  elsif v_sub.status = 'inactive' then
    begin
      perform public.internet_system_enable_on_payment(p_property_id, v_system);
      v_enabled := true;
    exception
      when others then
        v_enabled := false;
    end;
  end if;

  return jsonb_build_object(
    'balance_eur', v_bal,
    'cancelled_debt_disable', v_cancelled,
    'enabled_on_payment', v_enabled
  );
end;
$fn$;

revoke all on function public.internet_after_payment_work_orders(bigint) from public, anon;
grant execute on function public.internet_after_payment_work_orders(bigint) to authenticated, service_role;

create or replace function public.record_internet_payment(
  p_property_id bigint,
  p_amount_eur numeric,
  p_note text,
  p_idempotency_key uuid
)
returns table (
  ledger_id uuid,
  property_id bigint,
  amount_eur numeric,
  note text,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := nullif(btrim(auth.email()), '');
  v_amount numeric;
  v_note text;
  v_row public.internet_ledger%rowtype;
  v_inserted boolean := false;
begin
  if v_email is null then
    raise exception 'Not authorized.';
  end if;
  if not public.has_staff_role('администрация')
     and not public.has_staff_role('бухгалтер') then
    raise exception 'Not authorized.';
  end if;
  if p_idempotency_key is null then
    raise exception 'Idempotency key is required.';
  end if;
  if p_property_id is null then
    raise exception 'Property not found.';
  end if;

  v_amount := round(coalesce(p_amount_eur, 0), 2);
  if v_amount <= 0 then
    raise exception 'Amount must be greater than zero.';
  end if;
  v_note := nullif(btrim(coalesce(p_note, '')), '');

  select l.* into v_row
  from public.internet_ledger as l
  where l.idempotency_key = p_idempotency_key;

  if found then
    if v_row.property_id is distinct from p_property_id
       or v_row.kind is distinct from 'payment'
       or v_row.amount_eur is distinct from v_amount
       or v_row.note is distinct from v_note then
      raise exception 'Idempotency key conflict.';
    end if;
    return query
    select v_row.id, v_row.property_id, v_row.amount_eur, v_row.note, v_row.created_at;
    return;
  end if;

  perform 1 from public.properties as p where p.id = p_property_id;
  if not found then
    raise exception 'Property not found.';
  end if;

  insert into public.internet_ledger (
    property_id, kind, amount_eur, note, recorded_by_email, idempotency_key
  ) values (
    p_property_id, 'payment', v_amount, v_note, v_email, p_idempotency_key
  )
  returning * into v_row;
  v_inserted := true;

  if v_inserted then
    perform public.internet_after_payment_work_orders(p_property_id);
  end if;

  return query
  select v_row.id, v_row.property_id, v_row.amount_eur, v_row.note, v_row.created_at;
end;
$fn$;

revoke all on function public.record_internet_payment(bigint, numeric, text, uuid) from public, anon;
grant execute on function public.record_internet_payment(bigint, numeric, text, uuid) to authenticated;

create or replace function public.process_internet_debt_disconnects(
  p_grace_days integer default 2
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_today date := public.tariff_sofia_today();
  v_system uuid := '00000000-0000-0000-0000-000000000001'::uuid;
  v_grace integer := greatest(0, coalesce(p_grace_days, 2));
  v_created integer := 0;
  v_skipped integer := 0;
  r record;
begin
  for r in
    select s.id, s.property_id
    from public.internet_subscriptions as s
    where s.status = 'active'
      and public.internet_debt_overdue_by_days(s.property_id, v_grace)
    for update skip locked
  loop
    begin
      perform public.internet_system_disconnect_for_debt(r.property_id, v_system);
      v_created := v_created + 1;
    exception
      when others then
        v_skipped := v_skipped + 1;
    end;
  end loop;

  return jsonb_build_object(
    'created', v_created,
    'skipped', v_skipped,
    'grace_days', v_grace,
    'sofia_today', v_today
  );
end;
$fn$;

revoke all on function public.process_internet_debt_disconnects(integer) from public, anon;
grant execute on function public.process_internet_debt_disconnects(integer) to service_role;

do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('internet_debt_disconnect_sofia_07');
    exception
      when others then null;
    end;
    perform cron.schedule(
      'internet_debt_disconnect_sofia_07',
      '15 7 * * *',
      $cmd$select public.process_internet_debt_disconnects(2)$cmd$
    );
  end if;
end;
$cron$;

commit;
