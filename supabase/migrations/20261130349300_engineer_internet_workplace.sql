-- Engineer internet technical workplace (local firstrun-e2e).
-- No second registry: reuses system work_orders + internet_subscriptions.
-- Engineer sees only claimable/own internet WOs and non-PII technical subscription fields.
-- Writes stay claim/start/complete (existing) — no tariff/payment/owner PII.

-- ---------------------------------------------------------------------------
-- list_my_work_orders — expose internet_action for engineer filtering
-- ---------------------------------------------------------------------------

drop function if exists public.list_my_work_orders();

create or replace function public.list_my_work_orders()
returns table (
  id uuid,
  title text,
  instructions text,
  status text,
  priority text,
  scheduled_for timestamptz,
  target_property_id bigint,
  apartment_number text,
  location_description text,
  request_id bigint,
  request_subject text,
  requester_name text,
  requester_phone text,
  completed_at timestamptz,
  completion_note text,
  created_at timestamptz,
  internet_action text
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_staff_id integer;
begin
  if auth.uid() is null then
    raise exception 'list_my_work_orders: not authenticated' using errcode = '28000';
  end if;

  v_staff_id := public.current_staff_id();
  if v_staff_id is null then
    raise exception 'list_my_work_orders: not allowed' using errcode = '42501';
  end if;

  if not public.is_work_order_assignee_role(v_staff_id)
     and not exists (
       select 1 from public.work_orders as w
       where w.assigned_staff_id = v_staff_id
     ) then
    raise exception 'list_my_work_orders: not allowed' using errcode = '42501';
  end if;

  return query
  select
    wo.id,
    wo.title,
    wo.instructions,
    wo.status,
    wo.priority,
    wo.scheduled_for,
    wo.target_property_id,
    case when p.id is null then null else p.apartment_number::text end,
    wo.location_description,
    wo.request_id,
    r.subject,
    r.owner_name,
    r.owner_phone,
    wo.completed_at,
    wo.completion_note,
    wo.created_at,
    wo.internet_action
  from public.work_orders as wo
  left join public.properties as p on p.id = wo.target_property_id
  left join public.requests as r on r.id = wo.request_id
  where wo.assigned_staff_id = v_staff_id
    and wo.status in ('open', 'in_progress', 'completed')
  order by
    case wo.status
      when 'open' then 1
      when 'in_progress' then 2
      when 'completed' then 3
      else 4
    end,
    wo.scheduled_for nulls last,
    wo.created_at desc;
end;
$fn$;

revoke all on function public.list_my_work_orders() from public, anon;
grant execute on function public.list_my_work_orders() to authenticated;

-- ---------------------------------------------------------------------------
-- Engineer internet workplace list (claimable pool + own assigned internet WOs)
-- Technical fields only — no owner contacts, ledger, tariffs, payments.
-- ---------------------------------------------------------------------------

create or replace function public.list_engineer_internet_workplace()
returns table (
  work_order_id uuid,
  title text,
  instructions text,
  wo_status text,
  priority text,
  internet_action text,
  apartment_number text,
  property_id bigint,
  section_code text,
  block_code text,
  subscription_id uuid,
  subscription_status text,
  disable_reason text,
  period_end date,
  claimable boolean,
  assigned_to_me boolean,
  created_at timestamptz,
  completed_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_staff_id integer;
begin
  if auth.uid() is null then
    raise exception 'list_engineer_internet_workplace: not authenticated'
      using errcode = '28000';
  end if;

  if not (
    public.has_staff_role('инженер')
    or public.has_staff_role('администрация')
  ) then
    raise exception 'list_engineer_internet_workplace: not allowed'
      using errcode = '42501';
  end if;

  v_staff_id := public.current_staff_id();
  if v_staff_id is null then
    raise exception 'list_engineer_internet_workplace: not allowed'
      using errcode = '42501';
  end if;

  return query
  select
    wo.id,
    wo.title,
    wo.instructions,
    wo.status,
    wo.priority,
    wo.internet_action,
    case when p.id is null then null else p.apartment_number::text end,
    wo.target_property_id,
    case when p.id is null then null else p.section_code::text end,
    case when p.id is null then null else p.block_code::text end,
    s.id,
    s.status,
    s.disable_reason,
    s.period_end,
    ((wo.assigned_staff_id is null) and (wo.status = 'open')) as claimable,
    coalesce(wo.assigned_staff_id = v_staff_id, false) as assigned_to_me,
    wo.created_at,
    wo.completed_at
  from public.work_orders as wo
  left join public.properties as p on p.id = wo.target_property_id
  left join public.internet_subscriptions as s
    on s.id = wo.internet_subscription_id
  where wo.source_type = 'system'
    and wo.internet_action in ('enable', 'disable')
    and (
      (wo.assigned_staff_id is null and wo.status = 'open')
      or (
        wo.assigned_staff_id = v_staff_id
        and wo.status in ('open', 'in_progress', 'completed')
      )
      or (
        public.has_staff_role('администрация')
        and wo.status in ('open', 'in_progress', 'completed')
      )
    )
  order by
    case
      when wo.assigned_staff_id is null and wo.status = 'open' then 0
      when wo.status = 'in_progress' then 1
      when wo.status = 'open' then 2
      else 3
    end,
    wo.created_at desc;
end;
$fn$;

revoke all on function public.list_engineer_internet_workplace() from public;
revoke all on function public.list_engineer_internet_workplace() from anon;
grant execute on function public.list_engineer_internet_workplace() to authenticated;
