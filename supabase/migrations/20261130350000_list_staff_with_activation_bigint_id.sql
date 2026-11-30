-- staff.id is bigint; list_staff_with_activation declared integer and failed at runtime.
drop function if exists public.list_staff_with_activation();

create function public.list_staff_with_activation()
returns table (
  id bigint,
  name text,
  email text,
  phone text,
  role text,
  salary_eur numeric,
  active boolean,
  created_at timestamptz,
  activation_status text,
  pending_invite_id uuid,
  pending_invite_expires_at timestamptz,
  pending_delivery_status text,
  pending_delivery_error text
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
begin
  if not public.has_staff_role(v_admin) then
    raise exception 'list_staff_with_activation: not allowed' using errcode = '42501';
  end if;
  return query
  select
    s.id,
    s.name,
    s.email,
    s.phone,
    s.role,
    s.salary_eur,
    s.active,
    s.created_at,
    public.staff_activation_status(s) as activation_status,
    i.id as pending_invite_id,
    i.expires_at as pending_invite_expires_at,
    i.delivery_status as pending_delivery_status,
    i.delivery_error as pending_delivery_error
  from public.staff as s
  left join lateral (
    select inv.*
    from public.staff_access_invites as inv
    where inv.staff_id = s.id
      and inv.status = 'pending'
    order by inv.created_at desc
    limit 1
  ) as i on true
  order by s.name;
end;
$fn$;

revoke all on function public.list_staff_with_activation() from public, anon;
grant execute on function public.list_staff_with_activation() to authenticated;
