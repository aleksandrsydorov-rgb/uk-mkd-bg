-- Admin activate/deactivate (not only debt), paid-through display helpers,
-- and prepaid pause: while deactivated with remaining prepaid days, paid-through
-- extends by the pause duration so only factual usage days are consumed.

begin;

-- ---------------------------------------------------------------------------
-- Columns + disable_reason
-- ---------------------------------------------------------------------------
alter table public.internet_subscriptions
  add column if not exists prepaid_pause_days integer not null default 0;

alter table public.internet_subscriptions
  add column if not exists billing_paused_on date null;

comment on column public.internet_subscriptions.prepaid_pause_days is
  'Cumulative calendar days the prepaid window was extended because service was off.';
comment on column public.internet_subscriptions.billing_paused_on is
  'Sofia date when prepaid pause started (disable completed while still prepaid).';

alter table public.internet_subscriptions
  drop constraint if exists internet_subscriptions_disable_reason_check;

alter table public.internet_subscriptions
  add constraint internet_subscriptions_disable_reason_check
  check (
    disable_reason is null
    or disable_reason in ('owner_early', 'expiry', 'debt', 'admin')
  );

-- ---------------------------------------------------------------------------
-- Paid-through helpers
-- ---------------------------------------------------------------------------
create or replace function public.internet_paid_through_base(p_property_id bigint)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    (
      select max(p.period_end)
      from public.internet_paid_periods as p
      where p.property_id = p_property_id
    ),
    (
      select s.opening_paid_through
      from public.internet_subscriptions as s
      where s.property_id = p_property_id
    )
  );
$$;

revoke all on function public.internet_paid_through_base(bigint) from public, anon;
grant execute on function public.internet_paid_through_base(bigint) to authenticated;

create or replace function public.internet_paid_through_effective(
  p_property_id bigint,
  p_on_date date default null
)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_on date := coalesce(p_on_date, public.tariff_sofia_today());
  v_base date;
  v_paused_on date;
begin
  v_base := public.internet_paid_through_base(p_property_id);
  if v_base is null then
    return null;
  end if;

  select s.billing_paused_on
    into v_paused_on
  from public.internet_subscriptions as s
  where s.property_id = p_property_id;

  -- While paused, entitlement grows day-by-day; credit is written into paid periods on resume.
  if v_paused_on is not null and v_on > v_paused_on then
    return v_base + (v_on - v_paused_on);
  end if;

  return v_base;
end;
$fn$;

revoke all on function public.internet_paid_through_effective(bigint, date) from public, anon;
grant execute on function public.internet_paid_through_effective(bigint, date) to authenticated;

-- Extend latest paid period row (or opening_paid_through) by pause days.
create or replace function public.internet_apply_prepaid_pause_credit(
  p_property_id bigint,
  p_pause_days integer
)
returns date
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_latest public.internet_paid_periods%rowtype;
  v_new_end date;
  v_opening date;
begin
  if p_pause_days is null or p_pause_days <= 0 then
    return public.internet_paid_through_effective(p_property_id);
  end if;

  select p.* into v_latest
  from public.internet_paid_periods as p
  where p.property_id = p_property_id
  order by p.period_end desc, p.created_at desc
  limit 1;

  if found then
    v_new_end := v_latest.period_end + p_pause_days;
    update public.internet_paid_periods as p
       set period_end = v_new_end,
           calendar_days = (v_new_end - p.period_start) + 1
     where p.id = v_latest.id;
  else
    select s.opening_paid_through into v_opening
    from public.internet_subscriptions as s
    where s.property_id = p_property_id;
    if v_opening is not null then
      v_new_end := v_opening + p_pause_days;
      update public.internet_subscriptions as s
         set opening_paid_through = v_new_end,
             updated_at = now()
       where s.property_id = p_property_id;
    end if;
  end if;

  return public.internet_paid_through_base(p_property_id);
end;
$fn$;

revoke all on function public.internet_apply_prepaid_pause_credit(bigint, integer) from public, anon;
grant execute on function public.internet_apply_prepaid_pause_credit(bigint, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin deactivate (voluntary) — engineer WO, pause prepaid on complete
-- ---------------------------------------------------------------------------
create or replace function public.admin_request_internet_disable(p_property_id bigint)
returns public.internet_subscriptions
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid uuid := auth.uid();
  v_sub public.internet_subscriptions%rowtype;
  v_wo uuid;
begin
  if v_uid is null then
    raise exception 'admin_request_internet_disable: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role('администрация')
     and not public.has_staff_role('бухгалтер') then
    raise exception 'admin_request_internet_disable: not allowed'
      using errcode = '42501';
  end if;
  if p_property_id is null then
    raise exception 'admin_request_internet_disable: not found'
      using errcode = 'P0002';
  end if;

  perform public.assert_property_not_service_locked(p_property_id, 'internet');

  select s.* into v_sub
  from public.internet_subscriptions as s
  where s.property_id = p_property_id
  for update;

  if not found then
    raise exception 'admin_request_internet_disable: not found'
      using errcode = 'P0002';
  end if;

  if v_sub.status = 'pending_disable'
     and v_sub.disable_work_order_id is not null
     and exists (
       select 1 from public.work_orders as wo
       where wo.id = v_sub.disable_work_order_id
         and wo.status in ('open', 'in_progress')
     ) then
    return v_sub;
  end if;

  if v_sub.status is distinct from 'active' then
    raise exception 'admin_request_internet_disable: not active'
      using errcode = 'P0001';
  end if;

  v_wo := public.internet_create_system_work_order(
    v_sub.id, p_property_id, 'disable', v_uid
  );

  update public.internet_subscriptions as s
     set status = 'pending_disable',
         disable_reason = 'admin',
         disable_work_order_id = v_wo,
         next_charge_on = null,
         updated_at = now()
   where s.id = v_sub.id
  returning * into v_sub;

  return v_sub;
end;
$fn$;

revoke all on function public.admin_request_internet_disable(bigint) from public, anon;
grant execute on function public.admin_request_internet_disable(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin activate — engineer WO, no charge (prepaid pause credit applied on complete)
-- ---------------------------------------------------------------------------
create or replace function public.admin_request_internet_enable(p_property_id bigint)
returns public.internet_subscriptions
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid uuid := auth.uid();
  v_sub public.internet_subscriptions%rowtype;
  v_wo uuid;
begin
  if v_uid is null then
    raise exception 'admin_request_internet_enable: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role('администрация')
     and not public.has_staff_role('бухгалтер') then
    raise exception 'admin_request_internet_enable: not allowed'
      using errcode = '42501';
  end if;
  if p_property_id is null then
    raise exception 'admin_request_internet_enable: not found'
      using errcode = 'P0002';
  end if;

  perform public.assert_property_not_service_locked(p_property_id, 'internet');

  select s.* into v_sub
  from public.internet_subscriptions as s
  where s.property_id = p_property_id
  for update;

  if not found then
    raise exception 'admin_request_internet_enable: not found'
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
    raise exception 'admin_request_internet_enable: not inactive'
      using errcode = 'P0001';
  end if;

  v_wo := public.internet_create_system_work_order(
    v_sub.id, p_property_id, 'enable', v_uid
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

revoke all on function public.admin_request_internet_enable(bigint) from public, anon;
grant execute on function public.admin_request_internet_enable(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- complete_work_order: prepaid pause on disable; restore paid-through on enable
-- ---------------------------------------------------------------------------
create or replace function public.complete_work_order(
  p_work_order_id uuid,
  p_completion_note text default null,
  p_labor_cost_eur numeric default null
)
returns public.work_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_staff_id bigint;
  v_row public.work_orders%rowtype;
  v_note text;
  v_labor numeric;
  v_sub public.internet_subscriptions%rowtype;
  v_today date := public.tariff_sofia_today();
  v_paid_thru date;
  v_pause_days integer;
  v_reason text;
begin
  if auth.uid() is null then
    raise exception 'complete_work_order: not authenticated' using errcode = '28000';
  end if;
  v_staff_id := public.current_staff_id();
  if v_staff_id is null then
    raise exception 'complete_work_order: not allowed' using errcode = '42501';
  end if;

  select wo.* into v_row
  from public.work_orders as wo
  where wo.id = p_work_order_id
  for update;

  if not found then
    raise exception 'complete_work_order: not found or not completable' using errcode = 'P0002';
  end if;

  if v_row.assigned_staff_id is distinct from v_staff_id then
    raise exception 'complete_work_order: not allowed' using errcode = '42501';
  end if;

  if v_row.status = 'completed' then
    return v_row;
  end if;

  if v_row.status <> 'in_progress' then
    raise exception 'complete_work_order: not found or not completable' using errcode = 'P0002';
  end if;

  v_labor := round(coalesce(p_labor_cost_eur, -1)::numeric, 2);
  if v_labor is null or v_labor < 0 then
    raise exception 'complete_work_order: labor cost required'
      using errcode = '22023';
  end if;

  v_note := nullif(btrim(coalesce(p_completion_note, '')), '');

  update public.work_orders as wo
     set status = 'completed',
         completion_note = coalesce(v_note, wo.completion_note),
         labor_cost_eur = v_labor,
         completed_at = now(),
         updated_at = now(),
         updated_by = auth.uid()
   where wo.id = v_row.id
  returning * into v_row;

  if v_row.request_id is not null then
    update public.requests as r
       set status = 'выполнена'
     where r.id = v_row.request_id
       and r.status in ('новая', 'в работе');
  end if;

  if v_row.internet_subscription_id is not null and v_row.internet_action is not null then
    select s.* into v_sub
    from public.internet_subscriptions as s
    where s.id = v_row.internet_subscription_id
    for update;

    if found then
      if v_row.internet_action = 'enable'
         and v_sub.status = 'pending_enable' then
        v_pause_days := 0;
        if v_sub.billing_paused_on is not null and v_today > v_sub.billing_paused_on then
          v_pause_days := (v_today - v_sub.billing_paused_on);
        end if;

        if v_pause_days > 0 then
          perform public.internet_apply_prepaid_pause_credit(v_sub.property_id, v_pause_days);
        end if;

        v_paid_thru := public.internet_paid_through_base(v_sub.property_id);

        update public.internet_subscriptions as s
           set status = 'active',
               period_start = coalesce(s.period_start, v_today),
               period_end = case
                 when s.billing_mode = 'prepaid_period' then v_paid_thru
                 when v_paid_thru is not null and v_paid_thru >= v_today then v_paid_thru
                 else null
               end,
               pending_days = null,
               disable_reason = null,
               enable_work_order_id = null,
               billing_paused_on = null,
               prepaid_pause_days = coalesce(s.prepaid_pause_days, 0) + greatest(v_pause_days, 0),
               billing_day = coalesce(s.billing_day, public.internet_billing_day_from_date(v_today)),
               billing_anchor_date = coalesce(s.billing_anchor_date, v_today),
               next_charge_on = case
                 when s.billing_mode = 'prepaid_period' and v_paid_thru is not null
                   then v_paid_thru + 1
                 when v_paid_thru is not null and v_paid_thru >= v_today
                   then v_paid_thru + 1
                 else coalesce(
                   s.next_charge_on,
                   public.internet_add_one_month(coalesce(s.billing_anchor_date, v_today))
                 )
               end,
               updated_at = now()
         where s.id = v_sub.id;

      elsif v_row.internet_action = 'disable'
            and v_sub.status = 'pending_disable' then
        v_reason := coalesce(v_sub.disable_reason, '');
        v_paid_thru := public.internet_paid_through_effective(v_sub.property_id, v_today);

        if v_reason in ('admin', 'owner_early')
           and v_paid_thru is not null
           and v_paid_thru >= v_today then
          -- Pause prepaid: keep entitlement; paid-through grows while inactive.
          update public.internet_subscriptions as s
             set status = 'inactive',
                 pending_days = null,
                 period_end = v_paid_thru,
                 billing_day = null,
                 next_charge_on = null,
                 billing_paused_on = v_today,
                 disable_work_order_id = null,
                 updated_at = now()
           where s.id = v_sub.id;
        else
          -- Debt / expiry / unpaid: cut service; no pause credit.
          update public.internet_subscriptions as s
             set status = 'inactive',
                 pending_days = null,
                 period_end = v_today,
                 billing_day = null,
                 next_charge_on = null,
                 billing_paused_on = null,
                 disable_work_order_id = null,
                 updated_at = now()
           where s.id = v_sub.id;
        end if;
      end if;
    end if;
  end if;

  return v_row;
end;
$fn$;

revoke all on function public.complete_work_order(uuid, text, numeric) from public, anon;
grant execute on function public.complete_work_order(uuid, text, numeric) to authenticated;

comment on function public.complete_work_order(uuid, text, numeric) is
  'Complete assigned work order; labor_cost_eur required (>= 0). '
  'Internet disable with admin/owner_early pauses prepaid; enable applies pause credit.';

commit;
