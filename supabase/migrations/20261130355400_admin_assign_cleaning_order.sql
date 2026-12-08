begin;

-- Admin may assign a pending/confirmed cleaning order to a responsible staff
-- (cleaner or other work-order assignee), not only claim it for themselves.

create or replace function public.admin_assign_cleaning_order(
  p_order_id uuid,
  p_staff_id integer,
  p_create_work_order boolean default true
)
returns public.cleaning_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_staff integer := public.current_staff_id();
  v_assignee integer := p_staff_id;
  v_row public.cleaning_orders%rowtype;
  v_apt text;
  v_wo_id uuid := null;
  v_wo_ts timestamptz := null;
  v_is_admin boolean := public.has_staff_role(
    convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
  );
begin
  if auth.uid() is null then
    raise exception 'admin_assign_cleaning_order: not authenticated'
      using errcode = '28000';
  end if;
  if not v_is_admin then
    raise exception 'admin_assign_cleaning_order: not allowed'
      using errcode = '42501';
  end if;
  if v_staff is null then
    raise exception 'admin_assign_cleaning_order: not allowed'
      using errcode = '42501';
  end if;
  if v_assignee is null or not public.is_work_order_assignee_role(v_assignee) then
    raise exception 'admin_assign_cleaning_order: invalid assignee'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.staff as s
    where s.id = v_assignee
      and s.active is true
  ) then
    raise exception 'admin_assign_cleaning_order: assignee inactive'
      using errcode = '22023';
  end if;

  perform public.cleaning_assert_module();

  select o.* into v_row
  from public.cleaning_orders as o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'admin_assign_cleaning_order: not found'
      using errcode = 'P0002';
  end if;
  if v_row.status not in ('pending', 'confirmed') then
    raise exception 'admin_assign_cleaning_order: not assignable'
      using errcode = 'P0001';
  end if;
  if v_row.assigned_staff_id is not null
     and v_row.assigned_staff_id is distinct from v_assignee then
    raise exception 'admin_assign_cleaning_order: already assigned'
      using errcode = 'P0001';
  end if;

  select p.apartment_number::text into v_apt
  from public.properties as p where p.id = v_row.property_id;

  if v_row.preferred_date is not null then
    v_wo_ts := (v_row.preferred_date::timestamp at time zone 'Europe/Sofia');
  end if;

  if coalesce(p_create_work_order, true) then
    if v_row.work_order_id is null then
      insert into public.work_orders (
        title,
        instructions,
        status,
        priority,
        assigned_staff_id,
        scheduled_for,
        target_property_id,
        location_description,
        source_type,
        request_id,
        created_by,
        updated_by
      ) values (
        'Уборка кв. ' || coalesce(v_apt, '?'),
        coalesce(v_row.note, '') || case
          when v_row.preferred_date is not null
          then E'\nДата: ' || v_row.preferred_date::text
          else ''
        end || E'\nВид: ' || v_row.service_kind || E'\nСлот: ' || v_row.time_slot,
        'open',
        'normal',
        v_assignee,
        v_wo_ts,
        v_row.property_id,
        'Квартира ' || coalesce(v_apt, ''),
        'admin',
        null,
        auth.uid(),
        auth.uid()
      )
      returning id into v_wo_id;
    else
      update public.work_orders as wo
         set assigned_staff_id = v_assignee,
             updated_at = now(),
             updated_by = auth.uid()
       where wo.id = v_row.work_order_id
         and wo.status in ('open', 'in_progress');
      v_wo_id := v_row.work_order_id;
    end if;
  end if;

  update public.cleaning_orders as o
     set assigned_staff_id = v_assignee,
         work_order_id = coalesce(v_wo_id, o.work_order_id),
         confirmed_by = coalesce(o.confirmed_by, v_staff),
         confirmed_at = coalesce(o.confirmed_at, now()),
         status = case when o.status = 'pending' then 'confirmed' else o.status end,
         updated_at = now()
   where o.id = p_order_id
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.admin_assign_cleaning_order(uuid, integer, boolean)
  from public, anon;
grant execute on function public.admin_assign_cleaning_order(uuid, integer, boolean)
  to authenticated;

comment on function public.admin_assign_cleaning_order(uuid, integer, boolean) is
  'Complex admin: assign cleaning order to a responsible staff member (and optionally create/link work order).';

commit;
