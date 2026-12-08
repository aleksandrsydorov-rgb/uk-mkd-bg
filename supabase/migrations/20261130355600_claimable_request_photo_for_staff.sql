begin;

-- Let field staff see request photos before claiming (claimable pool) and after
-- assignment. Previously only admin / owner / guest could createSignedUrl.

-- ---------------------------------------------------------------------------
-- Storage read: claimable category match OR assigned work order
-- ---------------------------------------------------------------------------
create or replace function public.can_read_request_photo(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_name text := public.storage_object_path(p_name);
  v_property_id bigint;
  v_staff_id integer;
begin
  if v_name is null then
    return false;
  end if;

  if public.private_object_name_ok(v_name, 'requests') then
    begin
      v_property_id := split_part(v_name, '/', 2)::bigint;
    exception
      when others then
        return false;
    end;

    -- UK admin: any request object for an existing property.
    if public.has_staff_role(
      convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
    ) then
      return exists (select 1 from public.properties as p where p.id = v_property_id);
    end if;

    -- Owner: any object under requests/{property_id}/.
    if public.owns_property(v_property_id) then
      return exists (select 1 from public.properties as p where p.id = v_property_id);
    end if;

    v_staff_id := public.current_staff_id();
    if v_staff_id is not null then
      -- Field staff: photo of a claimable request in their category pool,
      -- or of a request linked to a WO assigned to them.
      return exists (
        select 1
        from public.requests as r
        where public.storage_object_path(r.photo_url) = v_name
          and r.property_id = v_property_id
          and (
            exists (
              select 1
              from public.work_orders as wo
              where wo.request_id = r.id
                and wo.assigned_staff_id = v_staff_id
                and wo.status in ('open', 'in_progress', 'completed')
            )
            or (
              public.staff_can_self_claim_requests(v_staff_id)
              and public.is_request_claimable_status(r.status)
              and public.staff_covers_request_category(v_staff_id, r.category)
              and not public.request_blocks_self_claim(r.id)
            )
          )
      );
    end if;

    -- Guest: own request photo only.
    return exists (
      select 1
      from public.requests as r
      where public.storage_object_path(r.photo_url) = v_name
        and r.property_id = v_property_id
        and public.guest_has_action(r.property_id, 'requests.own')
        and r.created_by_role = 'guest'
        and lower(btrim(coalesce(r.created_by_email, ''))) = lower(btrim(coalesce(auth.email(), '')))
    );
  end if;

  if public.private_object_name_ok(v_name, 'security') then
    begin
      v_property_id := split_part(v_name, '/', 2)::bigint;
    exception
      when others then
        return false;
    end;
    if public.has_staff_role(
         convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
       )
       or public.has_staff_role(
         convert_from(decode('d0bed185d180d0b0d0bdd0b0', 'hex'), 'utf8')
       ) then
      return exists (select 1 from public.properties as p where p.id = v_property_id);
    end if;
    if public.owns_property(v_property_id) then
      return exists (select 1 from public.properties as p where p.id = v_property_id);
    end if;
    return exists (
      select 1
      from public.security_requests as sr
      where v_name in (
          public.storage_object_path(sr.accepted_photo_path),
          public.storage_object_path(sr.handed_over_photo_path)
        )
        and sr.property_id = v_property_id
        and public.guest_has_action(sr.property_id, 'security.own')
        and sr.created_by_role = 'guest'
        and lower(btrim(coalesce(sr.created_by_email, ''))) = lower(btrim(coalesce(auth.email(), '')))
    );
  end if;

  return false;
end;
$fn$;

revoke all on function public.can_read_request_photo(text) from public, anon;
grant execute on function public.can_read_request_photo(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Claimable pool: expose photo_url for preview before accept
-- ---------------------------------------------------------------------------
drop function if exists public.list_claimable_requests();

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
  created_at timestamptz,
  photo_url text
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

  v_is_admin := public.has_staff_role(
    convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
  );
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
    r.created_at,
    r.photo_url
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

-- ---------------------------------------------------------------------------
-- My tasks: keep request photo after claim (labor + internet fields preserved)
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
