-- Apartment cleaning orders: shared claim pool → assigned "mine" (cleaner/admin).

begin;

alter table public.cleaning_orders
  add column if not exists assigned_staff_id integer
    references public.staff (id) on delete set null;

create index if not exists cleaning_orders_assigned_staff_idx
  on public.cleaning_orders (assigned_staff_id, status)
  where assigned_staff_id is not null;

create index if not exists cleaning_orders_claimable_idx
  on public.cleaning_orders (status, created_at)
  where assigned_staff_id is null and status in ('pending', 'confirmed');

comment on column public.cleaning_orders.assigned_staff_id is
  'Staff who claimed the apartment cleaning order from the shared pool; null = still in pool.';

drop function if exists public.admin_list_cleaning_orders(integer);

create or replace function public.admin_list_cleaning_orders(p_limit integer default 100)
returns table (
  id uuid,
  property_id bigint,
  apartment_number text,
  service_kind text,
  status text,
  preferred_date date,
  time_slot text,
  note text,
  admin_note text,
  created_by_role text,
  created_by_email text,
  work_order_id uuid,
  confirmed_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz,
  assigned_staff_id integer,
  assigned_to_me boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 500));
  v_staff integer := public.current_staff_id();
  v_is_admin boolean := public.has_staff_role(
    convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
  );
begin
  if not public.can_access_cleaning_orders() then
    raise exception 'admin_list_cleaning_orders: not allowed'
      using errcode = '42501';
  end if;
  perform public.cleaning_assert_module();

  return query
  select
    o.id,
    o.property_id,
    p.apartment_number::text,
    o.service_kind,
    o.status,
    o.preferred_date,
    o.time_slot,
    o.note,
    o.admin_note,
    o.created_by_role,
    o.created_by_email,
    o.work_order_id,
    o.confirmed_at,
    o.completed_at,
    o.cancelled_at,
    o.created_at,
    o.assigned_staff_id,
    (v_staff is not null and o.assigned_staff_id is not distinct from v_staff) as assigned_to_me
  from public.cleaning_orders as o
  join public.properties as p on p.id = o.property_id
  where
    v_is_admin
    or o.assigned_staff_id is null
    or o.assigned_staff_id is not distinct from v_staff
  order by o.created_at desc
  limit v_limit;
end;
$fn$;

revoke all on function public.admin_list_cleaning_orders(integer) from public, anon;
grant execute on function public.admin_list_cleaning_orders(integer) to authenticated;

create or replace function public.list_claimable_cleaning_orders()
returns table (
  id uuid,
  property_id bigint,
  apartment_number text,
  service_kind text,
  status text,
  preferred_date date,
  time_slot text,
  note text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if auth.uid() is null then
    raise exception 'list_claimable_cleaning_orders: not authenticated'
      using errcode = '28000';
  end if;
  if not public.can_access_cleaning_orders() then
    raise exception 'list_claimable_cleaning_orders: not allowed'
      using errcode = '42501';
  end if;
  perform public.cleaning_assert_module();

  return query
  select
    o.id,
    o.property_id,
    p.apartment_number::text,
    o.service_kind,
    o.status,
    o.preferred_date,
    o.time_slot,
    o.note,
    o.created_at
  from public.cleaning_orders as o
  join public.properties as p on p.id = o.property_id
  where o.assigned_staff_id is null
    and o.status in ('pending', 'confirmed')
  order by o.created_at asc
  limit 200;
end;
$fn$;

revoke all on function public.list_claimable_cleaning_orders() from public, anon;
grant execute on function public.list_claimable_cleaning_orders() to authenticated;

create or replace function public.claim_cleaning_order(p_order_id uuid)
returns public.cleaning_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_staff integer := public.current_staff_id();
  v_row public.cleaning_orders%rowtype;
  v_apt text;
  v_wo_id uuid := null;
  v_wo_ts timestamptz := null;
begin
  if auth.uid() is null then
    raise exception 'claim_cleaning_order: not authenticated'
      using errcode = '28000';
  end if;
  if not public.can_access_cleaning_orders() then
    raise exception 'claim_cleaning_order: not allowed'
      using errcode = '42501';
  end if;
  if v_staff is null or not public.is_work_order_assignee_role(v_staff) then
    raise exception 'claim_cleaning_order: not allowed'
      using errcode = '42501';
  end if;
  perform public.cleaning_assert_module();

  select o.* into v_row
  from public.cleaning_orders as o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'claim_cleaning_order: not found'
      using errcode = 'P0002';
  end if;
  if v_row.status not in ('pending', 'confirmed') or v_row.assigned_staff_id is not null then
    raise exception 'claim_cleaning_order: not claimable'
      using errcode = 'P0001';
  end if;

  select p.apartment_number::text into v_apt
  from public.properties as p where p.id = v_row.property_id;

  if v_row.preferred_date is not null then
    v_wo_ts := (v_row.preferred_date::timestamp at time zone 'Europe/Sofia');
  end if;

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
      v_staff,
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
       set assigned_staff_id = v_staff,
           updated_at = now(),
           updated_by = auth.uid()
     where wo.id = v_row.work_order_id
       and wo.status in ('open', 'in_progress')
       and wo.assigned_staff_id is null;
    v_wo_id := v_row.work_order_id;
  end if;

  update public.cleaning_orders as o
     set assigned_staff_id = v_staff,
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

revoke all on function public.claim_cleaning_order(uuid) from public, anon;
grant execute on function public.claim_cleaning_order(uuid) to authenticated;

-- Cleaners may only mutate assigned orders; admin unrestricted.
create or replace function public.admin_set_cleaning_order_status(
  p_order_id uuid,
  p_status text,
  p_admin_note text default null,
  p_create_work_order boolean default false
)
returns public.cleaning_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
  v_note text := nullif(btrim(coalesce(p_admin_note, '')), '');
  v_row public.cleaning_orders%rowtype;
  v_staff integer := public.current_staff_id();
  v_apt text;
  v_wo_id uuid := null;
  v_is_admin boolean := public.has_staff_role(
    convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
  );
begin
  if not public.can_access_cleaning_orders() then
    raise exception 'admin_set_cleaning_order_status: not allowed'
      using errcode = '42501';
  end if;
  perform public.cleaning_assert_module();

  if v_status is null or v_status not in ('confirmed', 'done', 'cancelled') then
    raise exception 'admin_set_cleaning_order_status: invalid status'
      using errcode = '22023';
  end if;

  if coalesce(p_create_work_order, false) and not v_is_admin then
    raise exception 'admin_set_cleaning_order_status: not allowed'
      using errcode = '42501';
  end if;

  select o.* into v_row
  from public.cleaning_orders as o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'admin_set_cleaning_order_status: not found'
      using errcode = 'P0002';
  end if;

  if not v_is_admin then
    if v_row.assigned_staff_id is null
       or v_row.assigned_staff_id is distinct from v_staff then
      raise exception 'admin_set_cleaning_order_status: claim required'
        using errcode = '42501';
    end if;
  end if;

  if v_status = 'confirmed' then
    if v_row.status is distinct from 'pending' then
      raise exception 'admin_set_cleaning_order_status: confirm only from pending'
        using errcode = 'P0001';
    end if;

    if coalesce(p_create_work_order, false) and v_row.work_order_id is null then
      select p.apartment_number::text into v_apt
      from public.properties as p where p.id = v_row.property_id;

      v_wo_id := (
        public.create_work_order(
          'Уборка кв. ' || coalesce(v_apt, '?'),
          coalesce(v_row.note, '') || case
            when v_row.preferred_date is not null
            then E'\nДата: ' || v_row.preferred_date::text
            else ''
          end || E'\nВид: ' || v_row.service_kind || E'\nСлот: ' || v_row.time_slot,
          'normal',
          coalesce(v_row.assigned_staff_id, v_staff),
          case
            when v_row.preferred_date is not null
            then (v_row.preferred_date::timestamp at time zone 'Europe/Sofia')
            else null
          end,
          v_row.property_id,
          'Квартира ' || coalesce(v_apt, ''),
          null
        )
      ).id;
    end if;

    update public.cleaning_orders as o
       set status = 'confirmed',
           confirmed_by = v_staff,
           confirmed_at = now(),
           admin_note = coalesce(v_note, o.admin_note),
           work_order_id = coalesce(v_wo_id, o.work_order_id),
           assigned_staff_id = coalesce(o.assigned_staff_id, v_staff),
           updated_at = now()
     where o.id = p_order_id
    returning * into v_row;

  elsif v_status = 'done' then
    if v_row.status not in ('pending', 'confirmed') then
      raise exception 'admin_set_cleaning_order_status: done only from pending/confirmed'
        using errcode = 'P0001';
    end if;
    update public.cleaning_orders as o
       set status = 'done',
           completed_at = now(),
           confirmed_by = coalesce(o.confirmed_by, v_staff),
           confirmed_at = coalesce(o.confirmed_at, now()),
           assigned_staff_id = coalesce(o.assigned_staff_id, v_staff),
           admin_note = coalesce(v_note, o.admin_note),
           owner_completed_seen_at = null,
           updated_at = now()
     where o.id = p_order_id
    returning * into v_row;

  else -- cancelled
    if v_row.status in ('done', 'cancelled') then
      raise exception 'admin_set_cleaning_order_status: cannot cancel terminal'
        using errcode = 'P0001';
    end if;
    update public.cleaning_orders as o
       set status = 'cancelled',
           cancelled_at = now(),
           admin_note = coalesce(v_note, o.admin_note),
           updated_at = now()
     where o.id = p_order_id
    returning * into v_row;
  end if;

  return v_row;
end;
$fn$;

revoke all on function public.admin_set_cleaning_order_status(
  uuid, text, text, boolean
) from public, anon;
grant execute on function public.admin_set_cleaning_order_status(
  uuid, text, text, boolean
) to authenticated;

create or replace function public.admin_update_cleaning_order_schedule(
  p_order_id uuid,
  p_preferred_date date default null,
  p_time_slot text default null
)
returns table (
  order_id uuid,
  changed boolean,
  preferred_date date,
  time_slot text,
  work_order_id uuid,
  assignee_staff_id integer,
  assignee_email text,
  previous_preferred_date date,
  previous_time_slot text
)
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.cleaning_orders%rowtype;
  v_slot text := nullif(btrim(coalesce(p_time_slot, '')), '');
  v_changed boolean := false;
  v_prev_date date;
  v_prev_slot text;
  v_assignee_id integer := null;
  v_assignee_email text := null;
  v_wo_ts timestamptz := null;
  v_today date := (timezone('Europe/Sofia', now()))::date;
  v_next_date date;
  v_staff integer := public.current_staff_id();
  v_is_admin boolean := public.has_staff_role(
    convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
  );
begin
  if not public.can_access_cleaning_orders() then
    raise exception 'admin_update_cleaning_order_schedule: not allowed'
      using errcode = '42501';
  end if;
  perform public.cleaning_assert_module();

  if v_slot is not null and v_slot not in ('morning', 'afternoon', 'any') then
    raise exception 'admin_update_cleaning_order_schedule: invalid time_slot'
      using errcode = '22023';
  end if;

  select o.* into v_row
  from public.cleaning_orders as o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'admin_update_cleaning_order_schedule: not found'
      using errcode = 'P0002';
  end if;

  if v_row.status in ('done', 'cancelled') then
    raise exception 'admin_update_cleaning_order_schedule: terminal order'
      using errcode = 'P0001';
  end if;

  if not v_is_admin then
    if v_row.assigned_staff_id is null
       or v_row.assigned_staff_id is distinct from v_staff then
      raise exception 'admin_update_cleaning_order_schedule: claim required'
        using errcode = '42501';
    end if;
  end if;

  v_prev_date := v_row.preferred_date;
  v_prev_slot := v_row.time_slot;
  v_next_date := coalesce(p_preferred_date, v_row.preferred_date);

  if v_next_date is not null and v_next_date < v_today then
    raise exception 'cleaning: preferred_date in the past'
      using errcode = '22023';
  end if;

  if v_next_date is distinct from v_row.preferred_date then
    v_changed := true;
  end if;
  if coalesce(v_slot, v_row.time_slot) is distinct from v_row.time_slot then
    v_changed := true;
  end if;

  if not v_changed then
    if v_row.work_order_id is not null then
      select wo.assigned_staff_id, public.email_core_normalize_email(s.email)
        into v_assignee_id, v_assignee_email
      from public.work_orders as wo
      left join public.staff as s on s.id = wo.assigned_staff_id
      where wo.id = v_row.work_order_id;
    end if;

    order_id := v_row.id;
    changed := false;
    preferred_date := v_row.preferred_date;
    time_slot := v_row.time_slot;
    work_order_id := v_row.work_order_id;
    assignee_staff_id := v_assignee_id;
    assignee_email := v_assignee_email;
    previous_preferred_date := v_prev_date;
    previous_time_slot := v_prev_slot;
    return next;
    return;
  end if;

  update public.cleaning_orders as o
     set preferred_date = coalesce(p_preferred_date, o.preferred_date),
         time_slot = coalesce(v_slot, o.time_slot),
         updated_at = now()
   where o.id = p_order_id
  returning * into v_row;

  if v_row.work_order_id is not null then
    if v_row.preferred_date is not null then
      v_wo_ts := (v_row.preferred_date::timestamp at time zone 'Europe/Sofia');
    else
      v_wo_ts := null;
    end if;

    update public.work_orders as wo
       set scheduled_for = v_wo_ts,
           updated_at = now()
     where wo.id = v_row.work_order_id
       and wo.status in ('open', 'in_progress');

    select wo.assigned_staff_id, public.email_core_normalize_email(s.email)
      into v_assignee_id, v_assignee_email
    from public.work_orders as wo
    left join public.staff as s on s.id = wo.assigned_staff_id
    where wo.id = v_row.work_order_id;
  end if;

  order_id := v_row.id;
  changed := true;
  preferred_date := v_row.preferred_date;
  time_slot := v_row.time_slot;
  work_order_id := v_row.work_order_id;
  assignee_staff_id := v_assignee_id;
  assignee_email := v_assignee_email;
  previous_preferred_date := v_prev_date;
  previous_time_slot := v_prev_slot;
  return next;
end;
$fn$;

revoke all on function public.admin_update_cleaning_order_schedule(uuid, date, text)
  from public, anon;
grant execute on function public.admin_update_cleaning_order_schedule(uuid, date, text)
  to authenticated;

commit;
