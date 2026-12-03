-- Guard cabinet: read-only history of requests handled during the active shift.

create or replace function public.guard_list_shift_history()
returns table (
  id uuid,
  property_id bigint,
  apartment_number text,
  post_id uuid,
  kind text,
  status text,
  delivery_mode text,
  guest_name text,
  expected_at timestamptz,
  courier_name text,
  delivery_note text,
  handover_item text,
  note text,
  created_at timestamptz,
  accepted_at timestamptz,
  accepted_photo_path text,
  handed_over_photo_path text,
  completion_mode text,
  handed_over_at timestamptz
)
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_shift public.security_shifts%rowtype;
begin
  if not public.has_staff_role('охрана') then
    raise exception 'guard_list_shift_history: not allowed'
      using errcode = '42501';
  end if;
  v_shift := public.guard_active_shift();
  if v_shift.id is null then
    return;
  end if;

  return query
  select
    r.id,
    r.property_id,
    p.apartment_number::text,
    r.post_id,
    r.kind,
    r.status,
    r.delivery_mode,
    r.guest_name,
    r.expected_at,
    r.courier_name,
    r.delivery_note,
    r.handover_item,
    r.note,
    r.created_at,
    r.accepted_at,
    r.accepted_photo_path,
    r.handed_over_photo_path,
    r.completion_mode,
    r.handed_over_at
  from public.security_requests as r
  join public.properties as p on p.id = r.property_id
  where r.post_id = v_shift.post_id
    and r.status in ('done', 'cancelled', 'expired')
    and (
      r.created_at >= v_shift.started_at
      or coalesce(r.accepted_at, r.created_at) >= v_shift.started_at
      or coalesce(r.handed_over_at, r.created_at) >= v_shift.started_at
      or coalesce(r.updated_at, r.created_at) >= v_shift.started_at
    )
  order by
    coalesce(r.handed_over_at, r.updated_at, r.created_at) desc,
    r.created_at desc
  limit 200;
end;
$fn$;

revoke all on function public.guard_list_shift_history() from public, anon;
grant execute on function public.guard_list_shift_history() to authenticated;

comment on function public.guard_list_shift_history() is
  'Terminal security requests for the active guard shift post since shift start.';
