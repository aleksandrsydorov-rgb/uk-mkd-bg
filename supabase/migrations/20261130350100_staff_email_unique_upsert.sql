-- Staff create: one email → one row; concurrent creates must not duplicate.
-- Upsert-by-email when p_id is null keeps re-submit / race safe.

create unique index if not exists staff_email_unique_lower_idx
  on public.staff (lower(btrim(email)))
  where email is not null and btrim(email) <> '';

create or replace function public.admin_upsert_staff(
  p_id integer,
  p_name text,
  p_role text,
  p_email text,
  p_phone text,
  p_active boolean,
  p_salary_eur numeric
)
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_id integer;
  v_name text := btrim(coalesce(p_name, ''));
  v_role text := btrim(coalesce(p_role, ''));
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
begin
  if auth.uid() is null then
    raise exception 'admin_upsert_staff: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_upsert_staff: not allowed'
      using errcode = '42501';
  end if;
  if v_name = '' then
    raise exception 'admin_upsert_staff: name required'
      using errcode = '22023';
  end if;
  if not public.is_allowed_staff_role(v_role) then
    raise exception 'admin_upsert_staff: invalid role'
      using errcode = '22023';
  end if;

  if p_id is null and v_email is not null then
    select s.id into v_id
    from public.staff as s
    where s.email is not null
      and lower(btrim(s.email)) = v_email
    order by s.id
    limit 1
    for update;
  elsif p_id is not null then
    v_id := p_id;
  end if;

  if v_id is null then
    insert into public.staff as s (name, role, email, phone, active, salary_eur)
    values (v_name, v_role, v_email, v_phone, coalesce(p_active, true), p_salary_eur)
    returning s.id into v_id;
  else
    -- Email uniqueness: refuse stealing another row's email.
    if v_email is not null then
      if exists (
        select 1
        from public.staff as s
        where s.id is distinct from v_id
          and s.email is not null
          and lower(btrim(s.email)) = v_email
      ) then
        raise exception 'admin_upsert_staff: email already used'
          using errcode = '23505';
      end if;
    end if;

    update public.staff as s
    set
      name = v_name,
      role = v_role,
      email = v_email,
      phone = v_phone,
      active = coalesce(p_active, true),
      salary_eur = p_salary_eur
    where s.id = v_id
    returning s.id into v_id;
    if v_id is null then
      raise exception 'admin_upsert_staff: staff not found'
        using errcode = 'P0002';
    end if;
  end if;

  return v_id;
end;
$fn$;

revoke all on function public.admin_upsert_staff(integer, text, text, text, text, boolean, numeric)
  from public, anon;
grant execute on function public.admin_upsert_staff(integer, text, text, text, text, boolean, numeric)
  to authenticated;

comment on function public.admin_upsert_staff(integer, text, text, text, text, boolean, numeric) is
  'Admin create/update staff; null p_id with email merges onto existing row (no duplicate).';
