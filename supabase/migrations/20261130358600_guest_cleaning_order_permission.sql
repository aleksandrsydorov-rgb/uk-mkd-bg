-- Guest invite may grant apartment cleaning orders (module cleaning).
-- Explicit toggle only — never auto-expanded for old invites.

begin;

create or replace function public.guest_action_keys()
returns text[]
language sql
immutable
as $fn$
  select array[
    'water.submit_readings',
    'electricity.submit_readings',
    'chat.with_uk',
    'requests.own',
    'security.own',
    'announcements.guest_audience',
    'documents.guest_audience',
    'services.overview',
    'cleaning.order'
  ]::text[];
$fn$;

revoke all on function public.guest_action_keys() from public, anon;
grant execute on function public.guest_action_keys() to authenticated;

create or replace function public.guest_action_required_module(p_action text)
returns text
language sql
immutable
as $fn$
  select case btrim(coalesce(p_action, ''))
    when 'water.submit_readings' then 'water'
    when 'electricity.submit_readings' then 'electricity'
    when 'chat.with_uk' then 'chat'
    when 'requests.own' then 'requests'
    when 'security.own' then 'security'
    when 'announcements.guest_audience' then 'announcements'
    when 'documents.guest_audience' then 'building_documents'
    when 'services.overview' then null
    when 'cleaning.order' then 'cleaning'
    else '__unknown__'
  end;
$fn$;

revoke all on function public.guest_action_required_module(text) from public, anon;
grant execute on function public.guest_action_required_module(text) to authenticated;

create or replace function public.owner_list_grantable_guest_actions(p_property_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_key text;
  v_mod text;
  v_out jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then
    raise exception 'Not authorized.';
  end if;
  if not public.owns_property(p_property_id) then
    raise exception 'Not authorized.';
  end if;
  if not public.guest_mode_module_enabled() then
    return '[]'::jsonb;
  end if;
  foreach v_key in array public.guest_action_keys()
  loop
    v_mod := public.guest_action_required_module(v_key);
    if v_mod is not null and not public.guest_module_enabled(v_mod) then
      continue;
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'action', v_key,
      'module_key', v_mod,
      'category', case
        when v_key like 'water.%' or v_key like 'electricity.%' then 'meters'
        when v_key like 'chat.%' then 'communication'
        when v_key like 'requests.%' or v_key like 'security.%' then 'requests'
        when v_key like 'announcements.%' or v_key like 'documents.%' then 'info'
        when v_key like 'cleaning.%' then 'services'
        else 'services'
      end
    ));
  end loop;
  return v_out;
end;
$fn$;

revoke all on function public.owner_list_grantable_guest_actions(bigint) from public, anon;
grant execute on function public.owner_list_grantable_guest_actions(bigint) to authenticated;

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
  if p_created_by_role not in ('owner', 'admin', 'guest') then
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
) from public, anon;

create or replace function public.owner_create_cleaning_order(
  p_property_id bigint,
  p_service_kind text,
  p_preferred_date date default null,
  p_time_slot text default 'any',
  p_note text default null
)
returns public.cleaning_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role text := 'owner';
begin
  if auth.uid() is null then
    raise exception 'owner_create_cleaning_order: not authenticated'
      using errcode = '28000';
  end if;
  if public.owns_property(p_property_id) then
    v_role := 'owner';
  elsif public.guest_has_action(p_property_id, 'cleaning.order') then
    v_role := 'guest';
  else
    raise exception 'owner_create_cleaning_order: not allowed'
      using errcode = '42501';
  end if;
  perform public.assert_property_not_service_locked(p_property_id, 'cleaning');
  return public.cleaning_insert_order(
    p_property_id, p_service_kind, p_preferred_date, p_time_slot, p_note, v_role
  );
end;
$fn$;

revoke all on function public.owner_create_cleaning_order(
  bigint, text, date, text, text
) from public, anon;
grant execute on function public.owner_create_cleaning_order(
  bigint, text, date, text, text
) to authenticated;

create or replace function public.owner_list_my_cleaning_orders(p_property_id bigint)
returns setof public.cleaning_orders
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  if auth.uid() is null then
    raise exception 'owner_list_my_cleaning_orders: not authenticated'
      using errcode = '28000';
  end if;
  perform public.cleaning_assert_module();
  if not (
    public.owns_property(p_property_id)
    or public.guest_has_action(p_property_id, 'cleaning.order')
  ) then
    raise exception 'owner_list_my_cleaning_orders: not allowed'
      using errcode = '42501';
  end if;
  return query
  select o.*
  from public.cleaning_orders as o
  where o.property_id = p_property_id
  order by o.created_at desc
  limit 100;
end;
$fn$;

revoke all on function public.owner_list_my_cleaning_orders(bigint) from public, anon;
grant execute on function public.owner_list_my_cleaning_orders(bigint) to authenticated;

create or replace function public.owner_cancel_cleaning_order(p_order_id uuid)
returns public.cleaning_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.cleaning_orders%rowtype;
begin
  if auth.uid() is null then
    raise exception 'owner_cancel_cleaning_order: not authenticated'
      using errcode = '28000';
  end if;
  perform public.cleaning_assert_module();

  select o.* into v_row
  from public.cleaning_orders as o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'owner_cancel_cleaning_order: not found'
      using errcode = 'P0002';
  end if;
  if not (
    public.owns_property(v_row.property_id)
    or public.guest_has_action(v_row.property_id, 'cleaning.order')
  ) then
    raise exception 'owner_cancel_cleaning_order: not allowed'
      using errcode = '42501';
  end if;
  if v_row.status is distinct from 'pending' then
    raise exception 'owner_cancel_cleaning_order: only pending'
      using errcode = 'P0001';
  end if;

  update public.cleaning_orders as o
     set status = 'cancelled',
         cancelled_at = now(),
         updated_at = now()
   where o.id = p_order_id
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.owner_cancel_cleaning_order(uuid) from public, anon;
grant execute on function public.owner_cancel_cleaning_order(uuid) to authenticated;

drop policy if exists cleaning_orders_select on public.cleaning_orders;
create policy cleaning_orders_select
  on public.cleaning_orders
  for select
  to authenticated
  using (
    public.can_access_cleaning_orders()
    or public.owns_property(property_id)
    or public.guest_has_action(property_id, 'cleaning.order')
  );

commit;
