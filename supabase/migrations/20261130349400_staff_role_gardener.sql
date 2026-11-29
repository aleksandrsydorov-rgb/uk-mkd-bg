-- AMADEUS 11 — staff role «садовник» + restore «охрана» in has_staff_role + landscaping category.
-- Local/firstrun only in this change set; does not alter production by itself.

-- ---------------------------------------------------------------------------
-- Role whitelist
-- ---------------------------------------------------------------------------

create or replace function public.is_allowed_staff_role(p_role text)
returns boolean
language sql
immutable
as $fn$
  select p_role in (
    convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8'), -- администрация
    convert_from(decode('d0b1d183d185d0b3d0b0d0bbd182d0b5d180', 'hex'), 'utf8'), -- бухгалтер
    convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8'), -- инженер
    convert_from(decode('d183d0b1d0bed180d189d0b8d0ba', 'hex'), 'utf8'), -- уборщик
    convert_from(decode('d0bed185d180d0b0d0bdd0b0', 'hex'), 'utf8'), -- охрана
    convert_from(decode('d181d0b0d0b4d0bed0b2d0bdd0b8d0ba', 'hex'), 'utf8') -- садовник
  );
$fn$;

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
        and s.role = p_role
    );
$fn$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select exists (
    select 1
    from public.staff as s
    where lower(btrim(s.email)) = lower(btrim(auth.email()))
      and s.active is true
      and public.is_allowed_staff_role(s.role)
  );
$fn$;

create or replace function public.current_staff_id()
returns integer
language sql
stable
security definer
set search_path = ''
as $fn$
  select s.id
  from public.staff as s
  where lower(btrim(s.email)) = lower(btrim(auth.email()))
    and s.active is true
    and public.is_allowed_staff_role(s.role)
  order by s.id
  limit 1;
$fn$;

-- Default WO assignee roles: admin always; caps; or cleaner/engineer/gardener without caps row.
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
        or c.can_receive_work_orders is true
        or (
          c.staff_id is null
          and s.role in (
            convert_from(decode('d183d0b1d0bed180d189d0b8d0ba', 'hex'), 'utf8'),
            convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8'),
            convert_from(decode('d181d0b0d0b4d0bed0b2d0bdd0b8d0ba', 'hex'), 'utf8')
          )
        )
      )
  );
$fn$;

-- ---------------------------------------------------------------------------
-- Landscaping request category «озеленение»
-- ---------------------------------------------------------------------------

alter table public.staff_request_category_scope
  drop constraint if exists staff_request_category_scope_category_check;

alter table public.staff_request_category_scope
  add constraint staff_request_category_scope_category_check
  check (
    category in (
      'сантехника',
      'электрика',
      'уборка',
      'отопление',
      'другое',
      'озеленение'
    )
  );

-- Patch category validation inside set_staff_work_profile (recreate body from live + new cat).
create or replace function public.set_staff_work_profile(
  p_staff_id integer,
  p_can_self_claim_requests boolean,
  p_can_receive_work_orders boolean,
  p_categories text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_cat text;
  v_cats text[] := coalesce(p_categories, array[]::text[]);
begin
  if not public.has_staff_role(v_role_admin) then
    raise exception 'set_staff_work_profile: not allowed' using errcode = '42501';
  end if;
  if p_staff_id is null then
    raise exception 'set_staff_work_profile: staff required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.staff as s where s.id = p_staff_id) then
    raise exception 'set_staff_work_profile: staff not found' using errcode = 'P0002';
  end if;

  foreach v_cat in array v_cats loop
    if v_cat not in (
      'сантехника',
      'электрика',
      'уборка',
      'отопление',
      'другое',
      'озеленение'
    ) then
      raise exception 'set_staff_work_profile: invalid category' using errcode = '22023';
    end if;
  end loop;

  insert into public.staff_work_capabilities as c (
    staff_id,
    can_self_claim_requests,
    can_receive_work_orders,
    updated_at,
    updated_by
  )
  values (
    p_staff_id,
    coalesce(p_can_self_claim_requests, false),
    coalesce(p_can_receive_work_orders, false),
    now(),
    auth.uid()
  )
  on conflict (staff_id) do update
  set
    can_self_claim_requests = excluded.can_self_claim_requests,
    can_receive_work_orders = excluded.can_receive_work_orders,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by;

  delete from public.staff_request_category_scope as sc
  where sc.staff_id = p_staff_id;

  if cardinality(v_cats) > 0 then
    insert into public.staff_request_category_scope (staff_id, category)
    select p_staff_id, x
    from unnest(v_cats) as x
    on conflict do nothing;
  end if;
end;
$fn$;

revoke all on function public.set_staff_work_profile(integer, boolean, boolean, text[])
  from public, anon;
grant execute on function public.set_staff_work_profile(integer, boolean, boolean, text[])
  to authenticated;

-- ---------------------------------------------------------------------------
-- Field expense staff: engineer + gardener (own expenses / receipts)
-- ---------------------------------------------------------------------------

create or replace function public.is_field_expense_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select
    public.has_staff_role(convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8'))
    or public.has_staff_role(convert_from(decode('d181d0b0d0b4d0bed0b2d0bdd0b8d0ba', 'hex'), 'utf8'));
$fn$;

revoke all on function public.is_field_expense_staff() from public, anon;
grant execute on function public.is_field_expense_staff() to authenticated, service_role;

create or replace function public.can_upload_expense_receipt(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_expense_id bigint;
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_role_accountant text := convert_from(decode('d0b1d183d185d0b3d0b0d0bbd182d0b5d180', 'hex'), 'utf8');
begin
  if p_name ~ '^expenses/pending/[0-9a-f-]{36}\.[a-z0-9]{1,8}$' then
    return public.is_staff()
      and (
        public.has_staff_role(v_role_admin)
        or public.has_staff_role(v_role_accountant)
        or public.is_field_expense_staff()
      );
  end if;
  if not public.private_object_name_ok(p_name, 'expenses') then
    return false;
  end if;
  begin
    v_expense_id := split_part(p_name, '/', 2)::bigint;
  exception when others then
    return false;
  end;
  return exists (
    select 1
    from public.uk_expenses as e
    where e.id = v_expense_id
      and public.is_staff()
      and (
        public.can_approve_uk_expenses()
        or (
          public.staff_owns_uk_expense(e)
          and not public.uk_expense_is_published(e.status)
          and (
            public.is_field_expense_staff()
            or public.has_staff_role(v_role_accountant)
            or public.has_staff_role(v_role_admin)
          )
        )
      )
  );
end;
$fn$;

revoke all on function public.can_upload_expense_receipt(text) from public, anon;
grant execute on function public.can_upload_expense_receipt(text) to authenticated, service_role;

-- Re-bind engineer_submit_expense / resubmit to allow gardener via is_field_expense_staff.
create or replace function public.engineer_submit_expense(
  p_expense_date date,
  p_amount numeric,
  p_title text,
  p_budget_category_id uuid,
  p_photo_urls text[] default array[]::text[],
  p_description text default null,
  p_work_order_id uuid default null,
  p_property_id bigint default null,
  p_common_area boolean default false
)
returns public.uk_expenses
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_staff_id integer := public.current_staff_id();
  v_email text := lower(btrim(coalesce(auth.email(), '')));
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_wo public.work_orders;
  v_row public.uk_expenses;
  v_pending text := 'на проверке';
  v_common boolean := coalesce(p_common_area, false);
  v_property_id bigint := p_property_id;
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
  if p_photo_urls is null or cardinality(p_photo_urls) < 1 then
    raise exception 'engineer_submit_expense: receipt required' using errcode = '23514';
  end if;
  if p_budget_category_id is null
     or not exists (
       select 1 from public.budget_categories as bc
       where bc.id = p_budget_category_id and bc.active is true
     ) then
    raise exception 'engineer_submit_expense: invalid budget category' using errcode = '22023';
  end if;

  if v_property_id is not null then
    if not exists (select 1 from public.properties as p where p.id = v_property_id) then
      raise exception 'engineer_submit_expense: property not found' using errcode = 'P0002';
    end if;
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
    common_area
  )
  values (
    p_expense_date,
    round(p_amount::numeric, 2),
    v_title,
    v_desc,
    v_pending,
    v_email,
    p_photo_urls,
    p_budget_category_id,
    p_work_order_id,
    v_property_id,
    v_common
  )
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.engineer_submit_expense(
  date, numeric, text, uuid, text[], text, uuid, bigint, boolean
) from public, anon;
grant execute on function public.engineer_submit_expense(
  date, numeric, text, uuid, text[], text, uuid, bigint, boolean
) to authenticated;

-- Resubmit: allow field expense staff who own the row
drop function if exists public.engineer_resubmit_expense(
  bigint, date, numeric, text, uuid, text[], text, uuid, bigint, boolean
);

create or replace function public.engineer_resubmit_expense(
  p_expense_id bigint,
  p_expense_date date,
  p_amount numeric,
  p_title text,
  p_budget_category_id uuid,
  p_photo_urls text[],
  p_description text default null,
  p_work_order_id uuid default null,
  p_property_id bigint default null,
  p_common_area boolean default false
)
returns public.uk_expenses
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_staff_id integer := public.current_staff_id();
  v_email text := lower(btrim(coalesce(auth.email(), '')));
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_row public.uk_expenses;
  v_returned text := 'на исправлении';
  v_pending text := 'на проверке';
  v_common boolean := coalesce(p_common_area, false);
begin
  if auth.uid() is null or v_email = '' then
    raise exception 'engineer_resubmit_expense: not authenticated' using errcode = '28000';
  end if;
  if v_staff_id is null then
    raise exception 'engineer_resubmit_expense: not allowed' using errcode = '42501';
  end if;
  if not (
    public.is_field_expense_staff()
    or public.has_staff_role(v_role_admin)
  ) then
    raise exception 'engineer_resubmit_expense: not allowed' using errcode = '42501';
  end if;

  select * into v_row from public.uk_expenses as e where e.id = p_expense_id;
  if not found then
    raise exception 'engineer_resubmit_expense: not found' using errcode = 'P0002';
  end if;
  if lower(btrim(coalesce(v_row.created_by, ''))) <> v_email
     and not public.has_staff_role(v_role_admin) then
    raise exception 'engineer_resubmit_expense: not owner' using errcode = '42501';
  end if;
  if v_row.status is distinct from v_returned then
    raise exception 'engineer_resubmit_expense: not returned' using errcode = '22023';
  end if;

  if p_expense_date is null then
    raise exception 'engineer_resubmit_expense: date required' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'engineer_resubmit_expense: amount required' using errcode = '22023';
  end if;
  if v_title is null then
    raise exception 'engineer_resubmit_expense: title required' using errcode = '22023';
  end if;
  if p_photo_urls is null or cardinality(p_photo_urls) < 1 then
    raise exception 'engineer_resubmit_expense: receipt required' using errcode = '23514';
  end if;
  if p_budget_category_id is null
     or not exists (
       select 1 from public.budget_categories as bc
       where bc.id = p_budget_category_id and bc.active is true
     ) then
    raise exception 'engineer_resubmit_expense: invalid budget category' using errcode = '22023';
  end if;

  update public.uk_expenses as e
  set
    expense_date = p_expense_date,
    amount = round(p_amount::numeric, 2),
    title = v_title,
    description = v_desc,
    status = v_pending,
    photo_urls = p_photo_urls,
    budget_category_id = p_budget_category_id,
    work_order_id = p_work_order_id,
    property_id = p_property_id,
    common_area = v_common,
    review_note = null,
    approved_at = null,
    approved_by = null
  where e.id = p_expense_id
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.engineer_resubmit_expense(
  bigint, date, numeric, text, uuid, text[], text, uuid, bigint, boolean
) from public, anon;
grant execute on function public.engineer_resubmit_expense(
  bigint, date, numeric, text, uuid, text[], text, uuid, bigint, boolean
) to authenticated;

comment on function public.is_field_expense_staff() is
  'Engineer or gardener — may submit/resubmit own operational expenses with receipts.';
