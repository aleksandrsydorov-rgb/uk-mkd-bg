-- Scope field «Мои расходы» to the staff cabinet that created the expense
-- (engineer vs gardener). Same email may hold both roles.

begin;

alter table public.uk_expenses
  add column if not exists created_as_role text;

comment on column public.uk_expenses.created_as_role is
  'Staff cabinet role used when submitting (инженер / садовник). Isolates my-expenses per workplace.';

create or replace function public.field_expense_role_from_request_category(p_category text)
returns text
language sql
immutable
as $fn$
  select case btrim(coalesce(p_category, ''))
    when convert_from(decode('d0bed0b7d0b5d0bbd0b5d0bdd0b5d0bdd0b8d0b5', 'hex'), 'utf8') -- озеленение
      then convert_from(decode('d181d0b0d0b4d0bed0b2d0bdd0b8d0ba', 'hex'), 'utf8') -- садовник
    when convert_from(decode('d183d0b1d0bed180d0bad0b0', 'hex'), 'utf8') -- уборка
      then convert_from(decode('d183d0b1d0bed180d189d0b8d0ba', 'hex'), 'utf8') -- уборщик
    when convert_from(decode('d181d0b0d0bdd182d0b5d185d0bdd0b8d0bad0b0', 'hex'), 'utf8') -- сантехника
      then convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8') -- инженер
    when convert_from(decode('d18dd0bbd0b5d0bad182d180d0b8d0bad0b0', 'hex'), 'utf8') -- электрика
      then convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8')
    when convert_from(decode('d0bed182d0bed0bfd0bbd0b5d0bdd0b8d0b5', 'hex'), 'utf8') -- отопление
      then convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8')
    when convert_from(decode('d0b4d180d183d0b3d0bed0b5', 'hex'), 'utf8') -- другое
      then convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8')
    else null
  end;
$fn$;

revoke all on function public.field_expense_role_from_request_category(text) from public, anon;
grant execute on function public.field_expense_role_from_request_category(text) to authenticated, service_role;

create or replace function public.normalize_field_expense_cabinet_role(p_role text)
returns text
language sql
immutable
as $fn$
  select case btrim(coalesce(p_role, ''))
    when convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8') then p_role -- инженер
    when convert_from(decode('d181d0b0d0b4d0bed0b2d0bdd0b8d0ba', 'hex'), 'utf8') then p_role -- садовник
    else null
  end;
$fn$;

revoke all on function public.normalize_field_expense_cabinet_role(text) from public, anon;
grant execute on function public.normalize_field_expense_cabinet_role(text) to authenticated, service_role;

-- Backfill from linked request category when possible.
update public.uk_expenses as e
set created_as_role = public.field_expense_role_from_request_category(r.category)
from public.work_orders as wo
left join public.requests as r on r.id = wo.request_id
where e.work_order_id = wo.id
  and e.created_as_role is null
  and public.field_expense_role_from_request_category(r.category) is not null;

drop function if exists public.engineer_submit_expense(
  date, numeric, text, uuid, text[], text, uuid, bigint, boolean, boolean
);

create or replace function public.engineer_submit_expense(
  p_expense_date date,
  p_amount numeric,
  p_title text,
  p_budget_category_id uuid,
  p_photo_urls text[] default array[]::text[],
  p_description text default null,
  p_work_order_id uuid default null,
  p_property_id bigint default null,
  p_common_area boolean default false,
  p_receipt_absent boolean default false,
  p_created_as_role text default null
)
returns public.uk_expenses
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_role_engineer text := convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8');
  v_role_gardener text := convert_from(decode('d181d0b0d0b4d0bed0b2d0bdd0b8d0ba', 'hex'), 'utf8');
  v_staff_id integer := public.current_staff_id();
  v_email text := lower(btrim(coalesce(auth.email(), '')));
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_wo public.work_orders;
  v_row public.uk_expenses;
  v_pending text := 'на проверке';
  v_common boolean := coalesce(p_common_area, false);
  v_property_id bigint := p_property_id;
  v_cat public.budget_categories%rowtype;
  v_absent boolean := coalesce(p_receipt_absent, false);
  v_photos text[] := coalesce(p_photo_urls, array[]::text[]);
  v_cabinet text := public.normalize_field_expense_cabinet_role(p_created_as_role);
  v_req_cat text;
  v_staff_role text;
begin
  if auth.uid() is null or v_email = '' then
    raise exception 'engineer_submit_expense: not authenticated' using errcode = '28000';
  end if;
  if v_staff_id is null then
    raise exception 'engineer_submit_expense: not allowed' using errcode = '42501';
  end if;
  if not (
    public.is_field_expense_staff()
    or public.has_staff_role(v_role_admin)
  ) then
    raise exception 'engineer_submit_expense: not allowed' using errcode = '42501';
  end if;

  if p_expense_date is null then
    raise exception 'engineer_submit_expense: date required' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'engineer_submit_expense: amount required' using errcode = '22023';
  end if;
  if v_title is null then
    raise exception 'engineer_submit_expense: title required' using errcode = '22023';
  end if;
  if v_desc is not null and char_length(v_desc) > 4000 then
    raise exception 'engineer_submit_expense: description too long' using errcode = '22023';
  end if;

  if v_absent then
    v_photos := array[]::text[];
  elsif cardinality(v_photos) < 1 then
    raise exception 'engineer_submit_expense: receipt required' using errcode = '23514';
  end if;

  select * into v_cat
  from public.budget_categories as bc
  where bc.id = p_budget_category_id and bc.active is true;
  if not found then
    raise exception 'engineer_submit_expense: invalid budget category' using errcode = '22023';
  end if;

  if p_work_order_id is not null then
    select * into v_wo from public.work_orders as w where w.id = p_work_order_id;
    if not found then
      raise exception 'engineer_submit_expense: work order not found' using errcode = 'P0002';
    end if;
    if v_wo.status in ('completed', 'cancelled') then
      raise exception 'engineer_submit_expense: work order closed' using errcode = '22023';
    end if;
    if v_wo.assigned_staff_id is distinct from v_staff_id
       and not public.has_staff_role(v_role_admin) then
      raise exception 'engineer_submit_expense: not assigned' using errcode = '42501';
    end if;
    if v_property_id is null then
      v_property_id := v_wo.target_property_id;
    end if;
    if v_cabinet is null and v_wo.request_id is not null then
      select r.category into v_req_cat
      from public.requests as r
      where r.id = v_wo.request_id;
      v_cabinet := public.normalize_field_expense_cabinet_role(
        public.field_expense_role_from_request_category(v_req_cat)
      );
    end if;
  end if;

  if v_cabinet is null then
    select s.role into v_staff_role from public.staff as s where s.id = v_staff_id;
    v_cabinet := public.normalize_field_expense_cabinet_role(v_staff_role);
  end if;

  if v_cabinet is null then
    if public.has_staff_role(v_role_gardener) and not public.has_staff_role(v_role_engineer) then
      v_cabinet := v_role_gardener;
    elsif public.has_staff_role(v_role_engineer) then
      v_cabinet := v_role_engineer;
    end if;
  end if;

  if v_cabinet is null
     or not public.has_staff_role(v_cabinet) then
    raise exception 'engineer_submit_expense: invalid cabinet role' using errcode = '22023';
  end if;

  if v_cat.counts_in_complex_budget is false then
    v_common := false;
    if v_property_id is null then
      raise exception 'engineer_submit_expense: client expense requires apartment'
        using errcode = '22023';
    end if;
  end if;

  if v_property_id is not null then
    if not exists (select 1 from public.properties as p where p.id = v_property_id) then
      raise exception 'engineer_submit_expense: property not found' using errcode = 'P0002';
    end if;
  end if;

  insert into public.uk_expenses (
    expense_date,
    amount,
    title,
    description,
    status,
    created_by,
    photo_urls,
    budget_category_id,
    work_order_id,
    property_id,
    common_area,
    receipt_absent,
    created_as_role
  )
  values (
    p_expense_date,
    round(p_amount::numeric, 2),
    v_title,
    v_desc,
    v_pending,
    v_email,
    v_photos,
    p_budget_category_id,
    p_work_order_id,
    v_property_id,
    v_common,
    v_absent,
    v_cabinet
  )
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.engineer_submit_expense(
  date, numeric, text, uuid, text[], text, uuid, bigint, boolean, boolean, text
) from public, anon;
grant execute on function public.engineer_submit_expense(
  date, numeric, text, uuid, text[], text, uuid, bigint, boolean, boolean, text
) to authenticated;

-- Keep work-order shortcut aligned with the new submit signature.
drop function if exists public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[], boolean, text
);
drop function if exists public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[], boolean, text, text
);

create or replace function public.engineer_submit_work_order_expense(
  p_work_order_id uuid,
  p_expense_date date,
  p_amount numeric,
  p_title text,
  p_photo_urls text[] default array[]::text[],
  p_receipt_absent boolean default false,
  p_expense_kind text default 'complex',
  p_created_as_role text default null
)
returns public.uk_expenses
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_cat uuid;
  v_kind text := lower(btrim(coalesce(p_expense_kind, 'complex')));
begin
  if v_kind not in ('client', 'complex') then
    raise exception 'engineer_submit_work_order_expense: invalid expense kind'
      using errcode = '22023';
  end if;

  if v_kind = 'client' then
    select c.id into v_cat
    from public.budget_categories as c
    where c.active is true
      and c.code = 'client_expense'
    limit 1;
  else
    select c.id into v_cat
    from public.budget_categories as c
    where c.active is true
      and c.code = 'complex_unassigned'
    limit 1;
  end if;

  if v_cat is null then
    raise exception 'engineer_submit_work_order_expense: no active budget category'
      using errcode = '22023';
  end if;

  return public.engineer_submit_expense(
    p_expense_date,
    p_amount,
    p_title,
    v_cat,
    p_photo_urls,
    null,
    p_work_order_id,
    null,
    false,
    coalesce(p_receipt_absent, false),
    p_created_as_role
  );
end;
$fn$;

revoke all on function public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[], boolean, text, text
) from public, anon;
grant execute on function public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[], boolean, text, text
) to authenticated;

commit;
