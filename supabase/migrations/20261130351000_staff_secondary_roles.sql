-- Dual staff workplaces: primary role + optional secondary_roles (e.g. охрана + инженер).
-- has_staff_role checks primary OR any secondary. One staff row / email stays unique.

begin;

alter table public.staff
  add column if not exists secondary_roles text[] not null default '{}'::text[];

comment on column public.staff.secondary_roles is
  'Extra allowed staff roles beyond staff.role (e.g. охрана alongside инженер).';

-- Normalize: distinct allowed roles, never equal to primary.
create or replace function public.normalize_staff_secondary_roles(
  p_primary text,
  p_roles text[]
)
returns text[]
language plpgsql
immutable
as $fn$
declare
  v_primary text := btrim(coalesce(p_primary, ''));
  v_in text[] := coalesce(p_roles, '{}'::text[]);
  v_role text;
  v_out text[] := '{}'::text[];
begin
  foreach v_role in array v_in loop
    v_role := btrim(coalesce(v_role, ''));
    if v_role = '' then
      continue;
    end if;
    if v_role = v_primary then
      continue;
    end if;
    if not public.is_allowed_staff_role(v_role) then
      raise exception 'normalize_staff_secondary_roles: invalid role'
        using errcode = '22023';
    end if;
    if not (v_role = any (v_out)) then
      v_out := array_append(v_out, v_role);
    end if;
  end loop;
  return v_out;
end;
$fn$;

revoke all on function public.normalize_staff_secondary_roles(text, text[]) from public, anon;
grant execute on function public.normalize_staff_secondary_roles(text, text[]) to authenticated;

alter table public.staff
  drop constraint if exists staff_secondary_roles_allowed_check;

alter table public.staff
  add constraint staff_secondary_roles_allowed_check
  check (
    secondary_roles = public.normalize_staff_secondary_roles(role, secondary_roles)
  );

create or replace function public.has_staff_role(p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select
    public.is_allowed_staff_role(p_role)
    and exists (
      select 1
      from public.staff as s
      where lower(btrim(s.email)) = lower(btrim(auth.email()))
        and s.active is true
        and (
          s.role = p_role
          or p_role = any (coalesce(s.secondary_roles, '{}'::text[]))
        )
    );
$fn$;

revoke all on function public.has_staff_role(text) from public, anon;
grant execute on function public.has_staff_role(text) to authenticated;

-- Default WO assignee roles also honour secondary engineer/cleaner/gardener.
create or replace function public.is_work_order_assignee_role(p_staff_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select exists (
    select 1
    from public.staff as s
    left join public.staff_work_capabilities as c on c.staff_id = s.id
    where s.id = p_staff_id
      and s.active is true
      and (
        s.role = convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
        or convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
          = any (coalesce(s.secondary_roles, '{}'::text[]))
        or c.can_receive_work_orders is true
        or (
          c.staff_id is null
          and (
            s.role in (
              convert_from(decode('d183d0b1d0bed180d189d0b8d0ba', 'hex'), 'utf8'),
              convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8'),
              convert_from(decode('d181d0b0d0b4d0bed0b2d0bdd0b8d0ba', 'hex'), 'utf8')
            )
            or exists (
              select 1
              from unnest(coalesce(s.secondary_roles, '{}'::text[])) as r(role)
              where r.role in (
                convert_from(decode('d183d0b1d0bed180d189d0b8d0ba', 'hex'), 'utf8'),
                convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8'),
                convert_from(decode('d181d0b0d0b4d0bed0b2d0bdd0b8d0ba', 'hex'), 'utf8')
              )
            )
          )
        )
      )
  );
$fn$;

create or replace function public.admin_set_staff_secondary_roles(
  p_staff_id integer,
  p_roles text[]
)
returns text[]
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_primary text;
  v_roles text[];
begin
  if auth.uid() is null then
    raise exception 'admin_set_staff_secondary_roles: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_set_staff_secondary_roles: not allowed'
      using errcode = '42501';
  end if;
  if p_staff_id is null then
    raise exception 'admin_set_staff_secondary_roles: staff required'
      using errcode = '22023';
  end if;

  select s.role into v_primary
  from public.staff as s
  where s.id = p_staff_id;
  if v_primary is null then
    raise exception 'admin_set_staff_secondary_roles: staff not found'
      using errcode = 'P0002';
  end if;

  v_roles := public.normalize_staff_secondary_roles(v_primary, p_roles);

  update public.staff as s
  set secondary_roles = v_roles
  where s.id = p_staff_id;

  return v_roles;
end;
$fn$;

revoke all on function public.admin_set_staff_secondary_roles(integer, text[]) from public, anon;
grant execute on function public.admin_set_staff_secondary_roles(integer, text[]) to authenticated;

comment on function public.admin_set_staff_secondary_roles(integer, text[]) is
  'Admin sets secondary staff roles for dual workplaces (guard + engineer, etc.).';

drop function if exists public.list_staff_with_activation();

create function public.list_staff_with_activation()
returns table (
  id bigint,
  name text,
  email text,
  phone text,
  role text,
  secondary_roles text[],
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
    coalesce(s.secondary_roles, '{}'::text[]) as secondary_roles,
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

commit;
