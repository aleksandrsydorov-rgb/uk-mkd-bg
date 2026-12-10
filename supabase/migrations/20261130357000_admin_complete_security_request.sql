-- Admin can complete open security requests so they do not stay pending.

begin;

create or replace function public.admin_complete_security_request(
  p_request_id uuid,
  p_note text default null
)
returns public.security_requests
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_staff integer := public.current_staff_id();
  v_row public.security_requests%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_mode text;
  v_delivery_mode text;
begin
  if auth.uid() is null then
    raise exception 'admin_complete_security_request: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_complete_security_request: not allowed'
      using errcode = '42501';
  end if;

  select r.* into v_row
  from public.security_requests as r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception 'admin_complete_security_request: not found'
      using errcode = 'P0002';
  end if;

  if v_row.status not in ('pending', 'seen', 'at_post', 'accepted') then
    raise exception 'admin_complete_security_request: not open'
      using errcode = '22023';
  end if;

  v_delivery_mode := coalesce(v_row.delivery_mode, 'hold_at_post');
  if v_row.kind = 'guest_pass' then
    v_mode := 'done';
  elsif v_row.kind = 'delivery' and v_delivery_mode = 'courier_pass' then
    v_mode := 'courier_passed';
  elsif v_row.kind in ('delivery', 'handover') then
    v_mode := 'handed_to_owner';
  else
    v_mode := 'done';
  end if;

  update public.security_requests as r
     set status = 'done',
         accepted_by = coalesce(r.accepted_by, v_staff),
         accepted_at = coalesce(r.accepted_at, now()),
         handed_over_by = coalesce(v_staff, r.handed_over_by),
         handed_over_at = coalesce(r.handed_over_at, now()),
         completion_mode = coalesce(r.completion_mode, v_mode),
         note = case
           when v_note is null then r.note
           when nullif(btrim(coalesce(r.note, '')), '') is null then v_note
           else r.note || E'\n\n[admin] ' || v_note
         end,
         updated_at = now()
   where r.id = v_row.id
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.admin_complete_security_request(uuid, text)
  from public, anon;
grant execute on function public.admin_complete_security_request(uuid, text)
  to authenticated;

comment on function public.admin_complete_security_request(uuid, text) is
  'Admin closes an open security request (pending/seen/at_post/accepted) as done.';

commit;
