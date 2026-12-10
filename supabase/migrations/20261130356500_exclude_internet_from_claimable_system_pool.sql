-- Internet enable/disable work orders belong only in the engineer Internet workplace
-- (list_engineer_internet_workplace / get_internet_open_task_counts).
-- Keep them out of «Доступные заявки» and «Мои задачи» general pools.

begin;

create or replace function public.list_claimable_system_work_orders()
returns table (
  id uuid,
  title text,
  instructions text,
  status text,
  priority text,
  apartment_number text,
  internet_action text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if auth.uid() is null then
    raise exception 'list_claimable_system_work_orders: not authenticated'
      using errcode = '28000';
  end if;
  if not (
    public.has_staff_role('инженер')
    or public.has_staff_role('администрация')
  ) then
    raise exception 'list_claimable_system_work_orders: not allowed'
      using errcode = '42501';
  end if;

  return query
  select
    wo.id,
    wo.title,
    wo.instructions,
    wo.status,
    wo.priority,
    case when p.id is null then null else p.apartment_number::text end,
    wo.internet_action,
    wo.created_at
  from public.work_orders as wo
  left join public.properties as p on p.id = wo.target_property_id
  where wo.source_type = 'system'
    and wo.status = 'open'
    and wo.assigned_staff_id is null
    and wo.internet_action is null
  order by wo.created_at asc;
end;
$fn$;

revoke all on function public.list_claimable_system_work_orders() from public;
revoke all on function public.list_claimable_system_work_orders() from anon;
grant execute on function public.list_claimable_system_work_orders() to authenticated;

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
  labor_cost_eur numeric,
  created_at timestamptz,
  internet_action text,
  request_photo_url text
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
    wo.labor_cost_eur,
    wo.created_at,
    wo.internet_action,
    r.photo_url
  from public.work_orders as wo
  left join public.properties as p on p.id = wo.target_property_id
  left join public.requests as r on r.id = wo.request_id
  where wo.assigned_staff_id = v_staff_id
    and wo.status in ('open', 'in_progress', 'completed')
    and wo.internet_action is null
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

commit;
