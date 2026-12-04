-- Owner apartment cleaning: preferred date not in the past; unseen "done" until owner opens cleaning.

begin;

alter table public.cleaning_orders
  add column if not exists owner_completed_seen_at timestamptz;

comment on column public.cleaning_orders.owner_completed_seen_at is
  'Set when the owning resident opens Клининг квартиры after status=done; null means unread for owner badges.';

create or replace function public.cleaning_insert_order(
  p_property_id bigint,
  p_service_kind text,
  p_preferred_date date,
  p_time_slot text,
  p_note text,
  p_created_by_role text
)
returns public.cleaning_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_kind text := nullif(btrim(coalesce(p_service_kind, '')), '');
  v_slot text := coalesce(nullif(btrim(coalesce(p_time_slot, '')), ''), 'any');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_today date := (timezone('Europe/Sofia', now()))::date;
  v_row public.cleaning_orders%rowtype;
begin
  perform public.cleaning_assert_module();

  if p_property_id is null then
    raise exception 'cleaning: property required'
      using errcode = '22023';
  end if;
  if not exists (select 1 from public.properties as p where p.id = p_property_id) then
    raise exception 'cleaning: property not found'
      using errcode = 'P0002';
  end if;
  if v_kind is null or v_kind not in ('standard', 'deep', 'after_guests') then
    raise exception 'cleaning: invalid service_kind'
      using errcode = '22023';
  end if;
  if v_slot not in ('morning', 'afternoon', 'any') then
    raise exception 'cleaning: invalid time_slot'
      using errcode = '22023';
  end if;
  if p_created_by_role not in ('owner', 'admin') then
    raise exception 'cleaning: invalid created_by_role'
      using errcode = '22023';
  end if;
  if v_email is null then
    raise exception 'cleaning: email required'
      using errcode = '28000';
  end if;
  if p_preferred_date is not null and p_preferred_date < v_today then
    raise exception 'cleaning: preferred_date in the past'
      using errcode = '22023';
  end if;

  insert into public.cleaning_orders (
    property_id, service_kind, preferred_date, time_slot, note,
    created_by_role, created_by_email
  ) values (
    p_property_id, v_kind, p_preferred_date, v_slot, v_note,
    p_created_by_role, v_email
  )
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.cleaning_insert_order(
  bigint, text, date, text, text, text
) from public;
revoke all on function public.cleaning_insert_order(
  bigint, text, date, text, text, text
) from anon;

-- Keep schedule updates from setting a past preferred date.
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

-- Re-open owner unread when staff marks the order done.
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
          null,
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

create or replace function public.owner_count_unseen_done_cleaning_orders(p_property_id bigint)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if auth.uid() is null then
    raise exception 'owner_count_unseen_done_cleaning_orders: not authenticated'
      using errcode = '28000';
  end if;
  perform public.cleaning_assert_module();
  if not public.owns_property(p_property_id) then
    raise exception 'owner_count_unseen_done_cleaning_orders: not allowed'
      using errcode = '42501';
  end if;

  return (
    select count(*)::integer
    from public.cleaning_orders as o
    where o.property_id = p_property_id
      and o.status = 'done'
      and o.owner_completed_seen_at is null
  );
end;
$fn$;

revoke all on function public.owner_count_unseen_done_cleaning_orders(bigint) from public;
revoke all on function public.owner_count_unseen_done_cleaning_orders(bigint) from anon;
grant execute on function public.owner_count_unseen_done_cleaning_orders(bigint) to authenticated;

create or replace function public.owner_mark_cleaning_orders_seen(p_property_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_n integer := 0;
begin
  if auth.uid() is null then
    raise exception 'owner_mark_cleaning_orders_seen: not authenticated'
      using errcode = '28000';
  end if;
  perform public.cleaning_assert_module();
  if not public.owns_property(p_property_id) then
    raise exception 'owner_mark_cleaning_orders_seen: not allowed'
      using errcode = '42501';
  end if;

  update public.cleaning_orders as o
     set owner_completed_seen_at = now(),
         updated_at = now()
   where o.property_id = p_property_id
     and o.status = 'done'
     and o.owner_completed_seen_at is null;

  get diagnostics v_n = row_count;
  return v_n;
end;
$fn$;

revoke all on function public.owner_mark_cleaning_orders_seen(bigint) from public;
revoke all on function public.owner_mark_cleaning_orders_seen(bigint) from anon;
grant execute on function public.owner_mark_cleaning_orders_seen(bigint) to authenticated;

commit;
