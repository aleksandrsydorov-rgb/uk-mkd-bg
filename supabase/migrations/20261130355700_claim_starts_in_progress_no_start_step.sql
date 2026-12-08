begin;

-- Self-claim = already «in work»: WO starts as in_progress so field staff
-- only need Complete (no separate Start step).

-- ---------------------------------------------------------------------------
-- Resident request claim → work order in_progress
-- ---------------------------------------------------------------------------
create or replace function public.claim_request_as_work_order(p_request_id bigint)
returns public.work_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_staff_id integer;
  v_req public.requests;
  v_row public.work_orders;
  v_title text;
  v_location text;
  v_is_admin boolean;
  v_admin_role text := convert_from(
    decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'),
    'utf8'
  );
begin
  if auth.uid() is null then
    raise exception 'claim_request_as_work_order: not authenticated' using errcode = '28000';
  end if;

  v_staff_id := public.current_staff_id();
  if v_staff_id is null then
    raise exception 'claim_request_as_work_order: not allowed' using errcode = '42501';
  end if;

  v_is_admin := public.has_staff_role(v_admin_role);
  if not v_is_admin and not public.staff_can_self_claim_requests(v_staff_id) then
    raise exception 'claim_request_as_work_order: no self-claim permission'
      using errcode = '42501';
  end if;

  if p_request_id is null then
    raise exception 'claim_request_as_work_order: request required' using errcode = '22023';
  end if;

  select r.* into v_req
  from public.requests as r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception 'claim_request_as_work_order: request not found' using errcode = 'P0002';
  end if;

  if not public.is_request_claimable_status(v_req.status) then
    raise exception 'claim_request_as_work_order: request not claimable' using errcode = '22023';
  end if;

  if not v_is_admin and not public.staff_covers_request_category(v_staff_id, v_req.category) then
    raise exception 'claim_request_as_work_order: not in your responsibility'
      using errcode = '42501';
  end if;

  if public.request_blocks_self_claim(v_req.id) then
    raise exception 'claim_request_as_work_order: already taken' using errcode = '23505';
  end if;

  v_title := nullif(btrim(coalesce(v_req.subject, '')), '');
  if v_title is null then
    v_title := 'Work order';
  end if;

  select case when p.id is null then null else ('№ ' || p.apartment_number::text) end
    into v_location
  from public.properties as p
  where p.id = v_req.property_id;

  insert into public.work_orders (
    title, instructions, status, priority, assigned_staff_id, scheduled_for,
    target_property_id, location_description, source_type, request_id,
    created_by, updated_by
  ) values (
    v_title,
    nullif(btrim(coalesce(v_req.description, '')), ''),
    'in_progress',
    public.map_request_priority_to_work_order(v_req.priority),
    v_staff_id,
    null,
    v_req.property_id,
    v_location,
    'request',
    v_req.id,
    auth.uid(),
    auth.uid()
  )
  returning * into v_row;

  perform public.mark_request_in_progress_for_work_order(v_req.id);

  return v_row;
exception
  when unique_violation then
    raise exception 'claim_request_as_work_order: already taken' using errcode = '23505';
end;
$fn$;

revoke all on function public.claim_request_as_work_order(bigint) from public;
revoke execute on function public.claim_request_as_work_order(bigint) from anon;
grant execute on function public.claim_request_as_work_order(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- System (internet) claim → in_progress
-- ---------------------------------------------------------------------------
create or replace function public.claim_system_work_order(p_work_order_id uuid)
returns public.work_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_staff_id integer;
  v_row public.work_orders;
  v_admin_role text := convert_from(
    decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'),
    'utf8'
  );
  v_eng_role text := convert_from(
    decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'),
    'utf8'
  );
begin
  if auth.uid() is null then
    raise exception 'claim_system_work_order: not authenticated'
      using errcode = '28000';
  end if;
  if not (
    public.has_staff_role(v_eng_role)
    or public.has_staff_role(v_admin_role)
  ) then
    raise exception 'claim_system_work_order: not allowed'
      using errcode = '42501';
  end if;

  v_staff_id := public.current_staff_id();
  if v_staff_id is null or not public.is_work_order_assignee_role(v_staff_id) then
    raise exception 'claim_system_work_order: not allowed'
      using errcode = '42501';
  end if;

  select wo.* into v_row
  from public.work_orders as wo
  where wo.id = p_work_order_id
  for update;

  if not found
     or v_row.source_type <> 'system'
     or v_row.status <> 'open'
     or v_row.assigned_staff_id is not null then
    raise exception 'claim_system_work_order: not claimable'
      using errcode = 'P0002';
  end if;

  update public.work_orders as wo
     set assigned_staff_id = v_staff_id,
         status = 'in_progress',
         updated_at = now(),
         updated_by = auth.uid()
   where wo.id = v_row.id
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.claim_system_work_order(uuid) from public;
revoke execute on function public.claim_system_work_order(uuid) from anon;
grant execute on function public.claim_system_work_order(uuid) to authenticated;

-- Already claimed but still «open»: treat as started.
update public.work_orders as wo
   set status = 'in_progress',
       updated_at = now()
 where wo.status = 'open'
   and wo.assigned_staff_id is not null;

commit;
