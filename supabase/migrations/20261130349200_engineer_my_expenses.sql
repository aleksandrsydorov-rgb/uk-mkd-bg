-- =============================================================================
-- Engineer «Мои расходы»: submit/resubmit with budget article + optional WO,
-- admin return-for-correction with note, tighten receipt read/upload ACL.
-- Does NOT change owner Book/finance rights or create a parallel expense registry.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

alter table public.uk_expenses
  add column if not exists description text null;

alter table public.uk_expenses
  add column if not exists review_note text null;

alter table public.uk_expenses
  add column if not exists property_id bigint null
    references public.properties (id)
    on delete set null;

alter table public.uk_expenses
  add column if not exists common_area boolean not null default false;

comment on column public.uk_expenses.description is
  'Optional longer description of what was purchased.';
comment on column public.uk_expenses.review_note is
  'Administrator note when returning an expense for correction.';
comment on column public.uk_expenses.property_id is
  'Optional apartment/object linked to the expense (null when common_area).';
comment on column public.uk_expenses.common_area is
  'True when the purchase is for a common area (no apartment).';

create index if not exists uk_expenses_property_id_idx
  on public.uk_expenses (property_id)
  where property_id is not null;

create index if not exists uk_expenses_created_by_lower_idx
  on public.uk_expenses (lower(btrim(created_by)))
  where created_by is not null;

-- Status: «на исправлении» is unpublished (budget execution ignores it).
do $ck$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'uk_expenses_status_known_ck'
      and conrelid = 'public.uk_expenses'::regclass
  ) then
    alter table public.uk_expenses
      add constraint uk_expenses_status_known_ck
      check (
        status is null
        or lower(btrim(status)) in (
          'на проверке',
          'на исправлении',
          'опубликован',
          'approved',
          'published',
          ''
        )
      );
  end if;
end;
$ck$;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.uk_expense_is_returned(p_status text)
returns boolean
language sql
immutable
set search_path = ''
as $fn$
  select lower(btrim(coalesce(p_status, ''))) in ('на исправлении', 'returned', 'needs_revision');
$fn$;

revoke all on function public.uk_expense_is_returned(text) from public, anon;
grant execute on function public.uk_expense_is_returned(text) to authenticated, service_role;

create or replace function public.uk_expense_budget_category_is_active(p_category_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select exists (
    select 1
    from public.budget_categories as c
    where c.id = p_category_id
      and c.active is true
  );
$fn$;

revoke all on function public.uk_expense_budget_category_is_active(uuid) from public, anon;
grant execute on function public.uk_expense_budget_category_is_active(uuid) to authenticated, service_role;

create or replace function public.staff_owns_uk_expense(p_expense public.uk_expenses)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select
    p_expense.created_by is not null
    and lower(btrim(p_expense.created_by)) = lower(btrim(coalesce(auth.email(), '')));
$fn$;

revoke all on function public.staff_owns_uk_expense(public.uk_expenses) from public, anon;
grant execute on function public.staff_owns_uk_expense(public.uk_expenses) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Receipt ACL: finance full; engineer own rows only; owners published only
-- ---------------------------------------------------------------------------

create or replace function public.can_read_expense_receipt(p_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_role_accountant text := convert_from(decode('d0b1d183d185d0b3d0b0d0bbd182d0b5d180', 'hex'), 'utf8');
begin
  return exists (
    select 1
    from public.uk_expenses as e
    where p_name = any (e.photo_urls)
      and (
        p_name like 'expenses/' || e.id::text || '/%'
        or p_name like 'expenses/pending/%'
      )
      and (
        public.has_staff_role(v_role_admin)
        or public.has_staff_role(v_role_accountant)
        or (
          public.is_staff()
          and public.staff_owns_uk_expense(e)
        )
        or (
          public.is_owner()
          and public.uk_expense_is_published(e.status)
        )
      )
  );
end;
$fn$;

revoke all on function public.can_read_expense_receipt(text) from public, anon;
grant execute on function public.can_read_expense_receipt(text) to authenticated, service_role;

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
  v_role_engineer text := convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8');
begin
  if p_name ~ '^expenses/pending/[0-9a-f-]{36}\.[a-z0-9]{1,8}$' then
    return public.is_staff()
      and (
        public.has_staff_role(v_role_admin)
        or public.has_staff_role(v_role_accountant)
        or public.has_staff_role(v_role_engineer)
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
            public.has_staff_role(v_role_engineer)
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

-- ---------------------------------------------------------------------------
-- engineer_submit_expense — with or without work order
-- ---------------------------------------------------------------------------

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
  v_role_engineer text := convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8');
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
    public.has_staff_role(v_role_engineer)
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
  if v_title is null or char_length(v_title) > 200 then
    raise exception 'engineer_submit_expense: title required' using errcode = '22023';
  end if;
  if v_desc is not null and char_length(v_desc) > 2000 then
    raise exception 'engineer_submit_expense: description too long' using errcode = '22023';
  end if;
  if p_photo_urls is null or cardinality(p_photo_urls) < 1 then
    raise exception 'engineer_submit_expense: receipt required' using errcode = '23514';
  end if;
  if p_budget_category_id is null
     or not public.uk_expense_budget_category_is_active(p_budget_category_id) then
    raise exception 'engineer_submit_expense: invalid budget category' using errcode = '22023';
  end if;

  if v_common then
    v_property_id := null;
  elsif v_property_id is not null then
    if not exists (select 1 from public.properties as p where p.id = v_property_id) then
      raise exception 'engineer_submit_expense: property not found' using errcode = 'P0002';
    end if;
  end if;

  if p_work_order_id is not null then
    if not public.staff_can_access_work_order(p_work_order_id) then
      raise exception 'engineer_submit_expense: not allowed' using errcode = '42501';
    end if;
    select * into v_wo from public.work_orders where id = p_work_order_id;
    if not found then
      raise exception 'engineer_submit_expense: work order not found' using errcode = 'P0002';
    end if;
    if v_wo.status not in ('open', 'in_progress') then
      raise exception 'engineer_submit_expense: work order closed' using errcode = '22023';
    end if;
    if v_wo.assigned_staff_id is distinct from v_staff_id
       and not public.has_staff_role(v_role_admin) then
      raise exception 'engineer_submit_expense: not assigned' using errcode = '42501';
    end if;
    if v_property_id is null and not v_common and v_wo.target_property_id is not null then
      v_property_id := v_wo.target_property_id;
    end if;
  end if;

  insert into public.uk_expenses (
    expense_date,
    amount,
    title,
    description,
    created_by,
    status,
    photo_urls,
    work_order_id,
    budget_category_id,
    property_id,
    common_area,
    receipt_enforced,
    review_note
  ) values (
    p_expense_date,
    p_amount,
    v_title,
    v_desc,
    v_email,
    v_pending,
    p_photo_urls,
    p_work_order_id,
    p_budget_category_id,
    v_property_id,
    v_common,
    true,
    null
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

comment on function public.engineer_submit_expense(
  date, numeric, text, uuid, text[], text, uuid, bigint, boolean
) is
  'Engineer/admin submits pending UK expense with active budget article and receipt. WO optional.';

-- Keep WO-only RPC as thin wrapper (optional category → repairs if active, else first active).
create or replace function public.engineer_submit_work_order_expense(
  p_work_order_id uuid,
  p_expense_date date,
  p_amount numeric,
  p_title text,
  p_photo_urls text[] default array[]::text[]
)
returns public.uk_expenses
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_cat uuid;
begin
  select c.id into v_cat
  from public.budget_categories as c
  where c.active is true
    and c.code = 'repairs'
  order by c.sort_order, c.code
  limit 1;

  if v_cat is null then
    select c.id into v_cat
    from public.budget_categories as c
    where c.active is true
    order by c.sort_order, c.code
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
    false
  );
end;
$fn$;

revoke all on function public.engineer_submit_work_order_expense(uuid, date, numeric, text, text[])
  from public, anon;
grant execute on function public.engineer_submit_work_order_expense(uuid, date, numeric, text, text[])
  to authenticated;

-- ---------------------------------------------------------------------------
-- Resubmit returned expense (own only)
-- ---------------------------------------------------------------------------

create or replace function public.engineer_resubmit_expense(
  p_expense_id bigint,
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
  v_role_engineer text := convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8');
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_staff_id integer := public.current_staff_id();
  v_email text := lower(btrim(coalesce(auth.email(), '')));
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_desc text := nullif(btrim(coalesce(p_description, '')), '');
  v_row public.uk_expenses;
  v_common boolean := coalesce(p_common_area, false);
  v_property_id bigint := p_property_id;
  v_wo_id uuid := p_work_order_id;
begin
  if auth.uid() is null or v_email = '' then
    raise exception 'engineer_resubmit_expense: not authenticated' using errcode = '28000';
  end if;
  if v_staff_id is null or not (
    public.has_staff_role(v_role_engineer)
    or public.has_staff_role(v_role_admin)
  ) then
    raise exception 'engineer_resubmit_expense: not allowed' using errcode = '42501';
  end if;

  select * into v_row from public.uk_expenses where id = p_expense_id for update;
  if not found then
    raise exception 'engineer_resubmit_expense: not found' using errcode = 'P0002';
  end if;
  if not public.staff_owns_uk_expense(v_row)
     and not public.has_staff_role(v_role_admin) then
    raise exception 'engineer_resubmit_expense: not allowed' using errcode = '42501';
  end if;
  if not public.uk_expense_is_returned(v_row.status) then
    raise exception 'engineer_resubmit_expense: not returned' using errcode = '22023';
  end if;
  if public.uk_expense_is_published(v_row.status) then
    raise exception 'engineer_resubmit_expense: already published' using errcode = '22023';
  end if;

  if p_expense_date is null then
    raise exception 'engineer_resubmit_expense: date required' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'engineer_resubmit_expense: amount required' using errcode = '22023';
  end if;
  if v_title is null or char_length(v_title) > 200 then
    raise exception 'engineer_resubmit_expense: title required' using errcode = '22023';
  end if;
  if v_desc is not null and char_length(v_desc) > 2000 then
    raise exception 'engineer_resubmit_expense: description too long' using errcode = '22023';
  end if;
  if p_photo_urls is null or cardinality(p_photo_urls) < 1 then
    raise exception 'engineer_resubmit_expense: receipt required' using errcode = '23514';
  end if;
  if p_budget_category_id is null
     or not public.uk_expense_budget_category_is_active(p_budget_category_id) then
    raise exception 'engineer_resubmit_expense: invalid budget category' using errcode = '22023';
  end if;

  if v_common then
    v_property_id := null;
  elsif v_property_id is not null then
    if not exists (select 1 from public.properties as p where p.id = v_property_id) then
      raise exception 'engineer_resubmit_expense: property not found' using errcode = 'P0002';
    end if;
  end if;

  if v_wo_id is not null then
    if not public.staff_can_access_work_order(v_wo_id) then
      raise exception 'engineer_resubmit_expense: not allowed' using errcode = '42501';
    end if;
  end if;

  update public.uk_expenses
  set
    expense_date = p_expense_date,
    amount = p_amount,
    title = v_title,
    description = v_desc,
    budget_category_id = p_budget_category_id,
    photo_urls = p_photo_urls,
    work_order_id = v_wo_id,
    property_id = v_property_id,
    common_area = v_common,
    status = 'на проверке',
    review_note = null,
    approved_by = null,
    approved_at = null,
    receipt_enforced = true
  where id = p_expense_id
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

-- ---------------------------------------------------------------------------
-- Admin return for correction
-- ---------------------------------------------------------------------------

create or replace function public.admin_return_uk_expense(
  p_expense_id bigint,
  p_review_note text
)
returns public.uk_expenses
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_note text := nullif(btrim(coalesce(p_review_note, '')), '');
  v_row public.uk_expenses;
begin
  if auth.uid() is null then
    raise exception 'admin_return_uk_expense: not authenticated' using errcode = '28000';
  end if;
  if not public.can_approve_uk_expenses() then
    raise exception 'admin_return_uk_expense: not allowed' using errcode = '42501';
  end if;
  if v_note is null or char_length(v_note) > 2000 then
    raise exception 'admin_return_uk_expense: note required' using errcode = '22023';
  end if;

  select * into v_row from public.uk_expenses where id = p_expense_id for update;
  if not found then
    raise exception 'admin_return_uk_expense: not found' using errcode = 'P0002';
  end if;
  if public.uk_expense_is_published(v_row.status) then
    raise exception 'admin_return_uk_expense: already published' using errcode = '22023';
  end if;
  if coalesce(v_row.opening_import, false) then
    raise exception 'admin_return_uk_expense: opening row' using errcode = '22023';
  end if;

  update public.uk_expenses
  set
    status = 'на исправлении',
    review_note = v_note,
    approved_by = null,
    approved_at = null
  where id = p_expense_id
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.admin_return_uk_expense(bigint, text) from public, anon;
grant execute on function public.admin_return_uk_expense(bigint, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Block engineer direct approve / foreign update via RLS (already admin-only
-- update). SELECT remains: finance OR own created_by OR assigned WO.
-- ---------------------------------------------------------------------------

drop policy if exists uk_expenses_owner_staff_select on public.uk_expenses;
create policy uk_expenses_owner_staff_select
on public.uk_expenses
for select
to authenticated
using (
  public.has_staff_role(convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8'))
  or public.has_staff_role(convert_from(decode('d0b1d183d185d0b3d0b0d0bbd182d0b5d180', 'hex'), 'utf8'))
  or (
    public.is_owner()
    and public.uk_expense_is_published(status)
  )
  or (
    public.is_staff()
    and created_by is not null
    and lower(btrim(created_by)) = lower(btrim(coalesce(auth.email(), '')))
  )
);

commit;
