-- Staff email invites (mirror PB1 owner invites) + align expense approve to admin-only.

-- ---------------------------------------------------------------------------
-- can_approve_uk_expenses: UI is admin-only — keep SQL identical
-- ---------------------------------------------------------------------------
create or replace function public.can_approve_uk_expenses()
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select public.has_staff_role(
    convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
  );
$fn$;

revoke all on function public.can_approve_uk_expenses() from public, anon;
grant execute on function public.can_approve_uk_expenses() to authenticated;

-- ---------------------------------------------------------------------------
-- staff_access_invites
-- ---------------------------------------------------------------------------
create table if not exists public.staff_access_invites (
  id uuid primary key default gen_random_uuid(),
  staff_id integer not null references public.staff (id) on delete cascade,
  email text not null,
  role text not null,
  token_hash text not null,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'expired', 'revoked')),
  expires_at timestamptz not null,
  invited_by_staff_id integer null references public.staff (id) on delete set null,
  delivery_status text null,
  delivery_error text null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz null,
  constraint staff_access_invites_email_chk check (btrim(email) <> ''),
  constraint staff_access_invites_role_chk check (public.is_allowed_staff_role(role))
);

create unique index if not exists staff_access_invites_token_hash_uidx
  on public.staff_access_invites (token_hash);

create index if not exists staff_access_invites_staff_pending_idx
  on public.staff_access_invites (staff_id, status)
  where status = 'pending';

create index if not exists staff_access_invites_email_idx
  on public.staff_access_invites (lower(email));

alter table public.staff_access_invites enable row level security;

drop policy if exists staff_access_invites_admin_select on public.staff_access_invites;
create policy staff_access_invites_admin_select
  on public.staff_access_invites
  for select
  to authenticated
  using (
    public.has_staff_role(
      convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
    )
  );

revoke all on table public.staff_access_invites from public, anon;
grant select on table public.staff_access_invites to authenticated;

-- Activation label helper for UI
create or replace function public.staff_activation_status(p_staff public.staff)
returns text
language sql
stable
security definer
set search_path = ''
as $fn$
  select case
    when p_staff.active is true then 'active'
    when exists (
      select 1
      from public.staff_access_invites as i
      where i.staff_id = p_staff.id
        and i.status = 'pending'
        and i.expires_at > now()
    ) then 'pending_activation'
    else 'inactive'
  end;
$fn$;

revoke all on function public.staff_activation_status(public.staff) from public, anon;
grant execute on function public.staff_activation_status(public.staff) to authenticated;

create or replace function public.list_staff_with_activation()
returns table (
  id integer,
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

-- ---------------------------------------------------------------------------
-- Create / resend / revoke / accept
-- ---------------------------------------------------------------------------
create or replace function public.admin_create_staff_invite(
  p_staff_id integer,
  p_ttl_hours integer default 72
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_staff public.staff;
  v_actor integer := public.current_staff_id();
  v_token text;
  v_hash text;
  v_id uuid;
  v_hours integer := greatest(1, least(coalesce(p_ttl_hours, 72), 168));
  v_expires timestamptz := now() + make_interval(hours => v_hours);
begin
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_create_staff_invite: not allowed' using errcode = '42501';
  end if;
  select * into v_staff from public.staff as s where s.id = p_staff_id;
  if not found then
    raise exception 'admin_create_staff_invite: staff not found' using errcode = 'P0002';
  end if;
  if nullif(btrim(coalesce(v_staff.email, '')), '') is null then
    raise exception 'admin_create_staff_invite: email required' using errcode = '22023';
  end if;
  if not public.is_allowed_staff_role(v_staff.role) then
    raise exception 'admin_create_staff_invite: invalid role' using errcode = '22023';
  end if;

  -- Expire prior pending invites for this staff / email
  update public.staff_access_invites as i
  set status = 'expired'
  where i.status = 'pending'
    and (
      i.staff_id = p_staff_id
      or lower(i.email) = lower(btrim(v_staff.email))
    );

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  insert into public.staff_access_invites (
    staff_id, email, role, token_hash, status, expires_at, invited_by_staff_id, delivery_status
  )
  values (
    p_staff_id,
    lower(btrim(v_staff.email)),
    v_staff.role,
    v_hash,
    'pending',
    v_expires,
    v_actor,
    'pending'
  )
  returning id into v_id;

  -- First-time activation: force inactive until password set via invite.
  -- Re-invite for already-active staff keeps active=true (password reset path).
  if v_staff.active is not true
     or not exists (
       select 1
       from public.staff_access_invites as a
       where a.staff_id = p_staff_id
         and a.status = 'accepted'
     )
  then
    update public.staff set active = false where id = p_staff_id;
  end if;

  return jsonb_build_object(
    'invite_id', v_id,
    'staff_id', p_staff_id,
    'email', lower(btrim(v_staff.email)),
    'role', v_staff.role,
    'token', v_token,
    'expires_at', v_expires
  );
end;
$fn$;

revoke all on function public.admin_create_staff_invite(integer, integer) from public, anon;
grant execute on function public.admin_create_staff_invite(integer, integer) to authenticated;

create or replace function public.admin_resend_staff_invite(p_staff_id integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  return public.admin_create_staff_invite(p_staff_id, 72);
end;
$fn$;

revoke all on function public.admin_resend_staff_invite(integer) from public, anon;
grant execute on function public.admin_resend_staff_invite(integer) to authenticated;

create or replace function public.admin_set_staff_invite_delivery(
  p_invite_id uuid,
  p_delivery_status text,
  p_delivery_error text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
begin
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_set_staff_invite_delivery: not allowed' using errcode = '42501';
  end if;
  update public.staff_access_invites
  set
    delivery_status = nullif(btrim(coalesce(p_delivery_status, '')), ''),
    delivery_error = nullif(btrim(coalesce(p_delivery_error, '')), '')
  where id = p_invite_id;
end;
$fn$;

revoke all on function public.admin_set_staff_invite_delivery(uuid, text, text) from public, anon;
grant execute on function public.admin_set_staff_invite_delivery(uuid, text, text) to authenticated;

create or replace function public.admin_revoke_staff_invites(p_staff_id integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_n integer;
begin
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_revoke_staff_invites: not allowed' using errcode = '42501';
  end if;
  update public.staff_access_invites
  set status = 'revoked'
  where staff_id = p_staff_id
    and status = 'pending';
  get diagnostics v_n = row_count;
  return v_n;
end;
$fn$;

revoke all on function public.admin_revoke_staff_invites(integer) from public, anon;
grant execute on function public.admin_revoke_staff_invites(integer) to authenticated;

-- Preview / accept (anon + authenticated + service_role)
create or replace function public.accept_staff_invite(
  p_token text,
  p_mark_accepted boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_token text := nullif(btrim(coalesce(p_token, '')), '');
  v_hash text;
  v_inv public.staff_access_invites;
  v_staff public.staff;
  v_email text;
begin
  if v_token is null then
    raise exception 'accept_staff_invite: token required' using errcode = '22023';
  end if;
  v_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  select * into v_inv
  from public.staff_access_invites as i
  where i.token_hash = v_hash
  order by i.created_at desc
  limit 1;

  if not found then
    raise exception 'accept_staff_invite: invalid token' using errcode = 'P0002';
  end if;
  if v_inv.status = 'revoked' then
    raise exception 'accept_staff_invite: invite revoked' using errcode = '22023';
  end if;
  if v_inv.status = 'expired' or v_inv.expires_at <= now() then
    if v_inv.status = 'pending' then
      update public.staff_access_invites set status = 'expired' where id = v_inv.id;
    end if;
    raise exception 'accept_staff_invite: invite expired' using errcode = '22023';
  end if;
  if v_inv.status = 'accepted' then
    select * into v_staff from public.staff where id = v_inv.staff_id;
    return jsonb_build_object(
      'email', v_inv.email,
      'role', v_inv.role,
      'staff_id', v_inv.staff_id,
      'staff_name', coalesce(v_staff.name, ''),
      'already_accepted', true,
      'status', 'accepted'
    );
  end if;
  if v_inv.status is distinct from 'pending' then
    raise exception 'accept_staff_invite: invalid token' using errcode = 'P0002';
  end if;

  select * into v_staff from public.staff where id = v_inv.staff_id;
  if not found then
    raise exception 'accept_staff_invite: staff not found' using errcode = 'P0002';
  end if;
  if lower(btrim(coalesce(v_staff.email, ''))) is distinct from lower(v_inv.email) then
    raise exception 'accept_staff_invite: email mismatch' using errcode = '22023';
  end if;
  if v_staff.role is distinct from v_inv.role then
    -- Role on staff may have been updated by admin; use current staff.role at accept
    null;
  end if;

  if not coalesce(p_mark_accepted, false) then
    return jsonb_build_object(
      'email', v_inv.email,
      'role', v_staff.role,
      'staff_id', v_inv.staff_id,
      'staff_name', coalesce(v_staff.name, ''),
      'already_accepted', false,
      'status', 'pending',
      'expires_at', v_inv.expires_at
    );
  end if;

  -- Must be authenticated as invite email
  v_email := lower(btrim(coalesce(auth.email(), '')));
  if v_email = '' or auth.uid() is null then
    raise exception 'accept_staff_invite: authentication required' using errcode = '28000';
  end if;
  if v_email is distinct from lower(v_inv.email) then
    raise exception 'accept_staff_invite: email mismatch' using errcode = '22023';
  end if;

  update public.staff_access_invites
  set status = 'accepted', accepted_at = now()
  where id = v_inv.id;

  update public.staff
  set active = true
  where id = v_inv.staff_id;

  -- Expire other pending for same email
  update public.staff_access_invites
  set status = 'expired'
  where status = 'pending'
    and id is distinct from v_inv.id
    and (staff_id = v_inv.staff_id or lower(email) = lower(v_inv.email));

  return jsonb_build_object(
    'email', v_inv.email,
    'role', v_staff.role,
    'staff_id', v_inv.staff_id,
    'staff_name', coalesce(v_staff.name, ''),
    'already_accepted', false,
    'status', 'accepted'
  );
end;
$fn$;

revoke all on function public.accept_staff_invite(text, boolean) from public;
grant execute on function public.accept_staff_invite(text, boolean)
  to anon, authenticated, service_role;

-- Soft-delete / deactivate staff also revokes invites
create or replace function public.admin_deactivate_staff(p_staff_id integer)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
begin
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_deactivate_staff: not allowed' using errcode = '42501';
  end if;
  update public.staff set active = false where id = p_staff_id;
  perform public.admin_revoke_staff_invites(p_staff_id);
end;
$fn$;

revoke all on function public.admin_deactivate_staff(integer) from public, anon;
grant execute on function public.admin_deactivate_staff(integer) to authenticated;

comment on table public.staff_access_invites is
  'Staff workplace invites: token hash only; raw token returned once to admin for email/copy-link.';
