-- Admin may claim/start/complete available work orders (incl. internet system WOs).
-- Cancelling an unexecuted internet WO clears only that WO's pending subscription action.
-- Does not invent connected/inactive when the pending action was never completed.

begin;

-- ---------------------------------------------------------------------------
-- Administration counts as a work-order assignee (claim / my-tasks / assign-to-self).
-- Other roles unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.is_work_order_assignee_role(p_staff_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.staff as s
    left join public.staff_work_capabilities as c on c.staff_id = s.id
    where s.id = p_staff_id
      and s.active is true
      and (
        s.role = 'администрация'
        or c.can_receive_work_orders is true
        or (
          c.staff_id is null
          and s.role in ('уборщик', 'инженер')
        )
      )
  );
$$;

revoke all on function public.is_work_order_assignee_role(integer) from public;
revoke all on function public.is_work_order_assignee_role(integer) from anon;
grant execute on function public.is_work_order_assignee_role(integer) to authenticated;

-- Admin always sees My Tasks + may self-claim requests (all categories).
create or replace function public.get_my_work_claim_profile()
returns table (
  staff_id integer,
  can_self_claim_requests boolean,
  can_receive_work_orders boolean,
  can_see_my_tasks boolean,
  categories text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_staff_id integer;
  v_self_claim boolean;
  v_receive boolean;
  v_is_admin boolean;
begin
  if auth.uid() is null then
    raise exception 'get_my_work_claim_profile: not authenticated' using errcode = '28000';
  end if;

  v_staff_id := public.current_staff_id();
  if v_staff_id is null then
    raise exception 'get_my_work_claim_profile: not allowed' using errcode = '42501';
  end if;

  v_is_admin := public.has_staff_role('администрация');
  v_self_claim := v_is_admin or public.staff_can_self_claim_requests(v_staff_id);
  v_receive := public.is_work_order_assignee_role(v_staff_id);

  return query
  select
    v_staff_id,
    v_self_claim,
    v_receive,
    (
      v_is_admin
      or v_self_claim
      or v_receive
      or exists (
        select 1 from public.work_orders as wo
        where wo.assigned_staff_id = v_staff_id
      )
    ),
    coalesce(
      (select array_agg(sc.category order by sc.category)
       from public.staff_request_category_scope as sc
       where sc.staff_id = v_staff_id),
      '{}'::text[]
    );
end;
$fn$;

revoke all on function public.get_my_work_claim_profile() from public;
revoke execute on function public.get_my_work_claim_profile() from anon;
grant execute on function public.get_my_work_claim_profile() to authenticated;

-- Claimable requests: admin sees every claimable request (no category scope).
create or replace function public.list_claimable_requests()
returns table (
  request_id bigint,
  subject text,
  description text,
  category text,
  priority text,
  owner_name text,
  owner_phone text,
  property_id bigint,
  apartment_number text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_staff_id integer;
  v_is_admin boolean;
begin
  if auth.uid() is null then
    raise exception 'list_claimable_requests: not authenticated' using errcode = '28000';
  end if;

  v_staff_id := public.current_staff_id();
  if v_staff_id is null then
    raise exception 'list_claimable_requests: not allowed' using errcode = '42501';
  end if;

  v_is_admin := public.has_staff_role('администрация');
  if not v_is_admin and not public.staff_can_self_claim_requests(v_staff_id) then
    return;
  end if;

  return query
  select
    r.id,
    r.subject,
    r.description,
    r.category,
    r.priority,
    r.owner_name,
    r.owner_phone,
    r.property_id,
    case when p.id is null then null else p.apartment_number::text end,
    r.created_at
  from public.requests as r
  left join public.properties as p on p.id = r.property_id
  where public.is_request_claimable_status(r.status)
    and (
      v_is_admin
      or public.staff_covers_request_category(v_staff_id, r.category)
    )
    and not public.request_blocks_self_claim(r.id)
  order by r.created_at desc;
end;
$fn$;

revoke all on function public.list_claimable_requests() from public;
revoke execute on function public.list_claimable_requests() from anon;
grant execute on function public.list_claimable_requests() to authenticated;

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
begin
  if auth.uid() is null then
    raise exception 'claim_request_as_work_order: not authenticated' using errcode = '28000';
  end if;

  v_staff_id := public.current_staff_id();
  if v_staff_id is null then
    raise exception 'claim_request_as_work_order: not allowed' using errcode = '42501';
  end if;

  v_is_admin := public.has_staff_role('администрация');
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
    'open',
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

  -- Request status intentionally unchanged. No finance writes.
  return v_row;
exception
  when unique_violation then
    raise exception 'claim_request_as_work_order: already taken' using errcode = '23505';
end;
$fn$;

revoke all on function public.claim_request_as_work_order(bigint) from public;
revoke execute on function public.claim_request_as_work_order(bigint) from anon;
grant execute on function public.claim_request_as_work_order(bigint) to authenticated;

-- System / internet pool: engineer OR administration.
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
  order by wo.created_at asc;
end;
$fn$;

revoke all on function public.list_claimable_system_work_orders() from public;
revoke all on function public.list_claimable_system_work_orders() from anon;
grant execute on function public.list_claimable_system_work_orders() to authenticated;

create or replace function public.claim_system_work_order(p_work_order_id uuid)
returns public.work_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_staff_id integer;
  v_row public.work_orders;
begin
  if auth.uid() is null then
    raise exception 'claim_system_work_order: not authenticated'
      using errcode = '28000';
  end if;
  if not (
    public.has_staff_role('инженер')
    or public.has_staff_role('администрация')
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
         updated_at = now(),
         updated_by = auth.uid()
   where wo.id = v_row.id
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.claim_system_work_order(uuid) from public;
revoke all on function public.claim_system_work_order(uuid) from anon;
grant execute on function public.claim_system_work_order(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Cancel WO: sync linked internet pending action for THIS WO only.
-- Unexecuted disable → restore prior active service fields (no invented status).
-- Unexecuted enable → inactive (same outcome as cancel_internet_connect_request).
-- Already-completed disconnect (inactive) is never restored.
-- ---------------------------------------------------------------------------
create or replace function public.cancel_work_order(
  p_work_order_id uuid
)
returns public.work_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.work_orders;
  v_sub public.internet_subscriptions%rowtype;
  v_next date;
begin
  if auth.uid() is null then
    raise exception 'cancel_work_order: not authenticated'
      using errcode = '28000';
  end if;

  if not public.has_staff_role('администрация') then
    raise exception 'cancel_work_order: not allowed'
      using errcode = '42501';
  end if;

  select wo.* into v_row
  from public.work_orders as wo
  where wo.id = p_work_order_id
  for update;

  if not found or v_row.status not in ('open', 'in_progress') then
    raise exception 'cancel_work_order: not found or not cancellable'
      using errcode = 'P0002';
  end if;

  update public.work_orders as wo
     set status = 'cancelled',
         updated_at = now(),
         updated_by = auth.uid()
   where wo.id = v_row.id
  returning * into v_row;

  if v_row.internet_subscription_id is not null
     and v_row.internet_action is not null then
    select s.* into v_sub
    from public.internet_subscriptions as s
    where s.id = v_row.internet_subscription_id
    for update;

    if found then
      if v_row.internet_action = 'disable'
         and v_sub.status = 'pending_disable'
         and v_sub.disable_work_order_id is not distinct from v_row.id then
        -- Disconnect was requested but never executed → service stays active.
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
      elsif v_row.internet_action = 'enable'
            and v_sub.status = 'pending_enable'
            and v_sub.enable_work_order_id is not distinct from v_row.id then
        -- Connect never completed → no active service.
        update public.internet_subscriptions as s
           set status = 'inactive',
               period_start = null,
               period_end = null,
               pending_days = null,
               disable_reason = null,
               enable_work_order_id = null,
               billing_day = null,
               billing_anchor_date = null,
               next_charge_on = null,
               updated_at = now()
         where s.id = v_sub.id;
      end if;
      -- If status is already inactive/active for another reason, leave it alone.
    end if;
  end if;

  return v_row;
end;
$fn$;

revoke all on function public.cancel_work_order(uuid) from public;
revoke execute on function public.cancel_work_order(uuid) from anon;
grant execute on function public.cancel_work_order(uuid) to authenticated;

-- Heal leftovers from earlier cancel_work_order (cancelled WO, pending still set).
update public.internet_subscriptions as s
   set status = 'active',
       disable_reason = null,
       disable_work_order_id = null,
       next_charge_on = case
         when s.next_charge_on is not null then s.next_charge_on
         when s.billing_anchor_date is not null then public.internet_add_one_month(s.billing_anchor_date)
         else null
       end,
       updated_at = now()
  from public.work_orders as wo
 where s.disable_work_order_id = wo.id
   and wo.status = 'cancelled'
   and wo.internet_action = 'disable'
   and s.status = 'pending_disable';

update public.internet_subscriptions as s
   set status = 'inactive',
       period_start = null,
       period_end = null,
       pending_days = null,
       disable_reason = null,
       enable_work_order_id = null,
       billing_day = null,
       billing_anchor_date = null,
       next_charge_on = null,
       updated_at = now()
  from public.work_orders as wo
 where s.enable_work_order_id = wo.id
   and wo.status = 'cancelled'
   and wo.internet_action = 'enable'
   and s.status = 'pending_enable';

commit;
