-- =============================================================================
-- Engineer Stage 2: work-order message thread + expense linked to own WO.
-- Also expose target_property_id on list_my_work_orders for readings/expenses UI.
-- Does NOT change expense approval rules (admin still publishes/approves).
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- Access helper
-- ---------------------------------------------------------------------------

create or replace function public.staff_can_access_work_order(p_work_order_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_staff_id integer := public.current_staff_id();
begin
  if p_work_order_id is null or v_staff_id is null then
    return false;
  end if;
  if public.has_staff_role(v_role_admin) then
    return exists (select 1 from public.work_orders as wo where wo.id = p_work_order_id);
  end if;
  return exists (
    select 1
    from public.work_orders as wo
    where wo.id = p_work_order_id
      and wo.assigned_staff_id = v_staff_id
  );
end;
$fn$;

revoke all on function public.staff_can_access_work_order(uuid) from public, anon;
grant execute on function public.staff_can_access_work_order(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Messages (task thread only — not building chat)
-- ---------------------------------------------------------------------------

create table if not exists public.work_order_messages (
  id uuid primary key default gen_random_uuid(),
  work_order_id uuid not null
    references public.work_orders (id)
    on delete cascade,
  author_staff_id integer null
    references public.staff (id)
    on delete set null,
  author_email text not null,
  body text not null,
  created_at timestamptz not null default now(),
  constraint work_order_messages_body_ck check (char_length(btrim(body)) between 1 and 4000)
);

create index if not exists work_order_messages_wo_created_idx
  on public.work_order_messages (work_order_id, created_at);

alter table public.work_order_messages enable row level security;

drop policy if exists work_order_messages_select on public.work_order_messages;
create policy work_order_messages_select
on public.work_order_messages
for select
to authenticated
using (public.staff_can_access_work_order(work_order_id));

-- Writes only via SECURITY DEFINER RPCs
drop policy if exists work_order_messages_insert on public.work_order_messages;
drop policy if exists work_order_messages_update on public.work_order_messages;
drop policy if exists work_order_messages_delete on public.work_order_messages;

revoke all on table public.work_order_messages from public, anon;
grant select on table public.work_order_messages to authenticated;
grant all on table public.work_order_messages to service_role;

create or replace function public.list_work_order_messages(p_work_order_id uuid)
returns table (
  id uuid,
  work_order_id uuid,
  author_staff_id integer,
  author_email text,
  author_name text,
  body text,
  created_at timestamptz,
  is_mine boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_staff_id integer := public.current_staff_id();
begin
  if auth.uid() is null then
    raise exception 'list_work_order_messages: not authenticated' using errcode = '28000';
  end if;
  if not public.staff_can_access_work_order(p_work_order_id) then
    raise exception 'list_work_order_messages: not allowed' using errcode = '42501';
  end if;

  return query
  select
    m.id,
    m.work_order_id,
    m.author_staff_id,
    m.author_email,
    coalesce(s.name, m.author_email) as author_name,
    m.body,
    m.created_at,
    (m.author_staff_id is not null and m.author_staff_id = v_staff_id) as is_mine
  from public.work_order_messages as m
  left join public.staff as s on s.id = m.author_staff_id
  where m.work_order_id = p_work_order_id
  order by m.created_at asc, m.id asc;
end;
$fn$;

revoke all on function public.list_work_order_messages(uuid) from public, anon;
grant execute on function public.list_work_order_messages(uuid) to authenticated;

create or replace function public.post_work_order_message(
  p_work_order_id uuid,
  p_body text
)
returns public.work_order_messages
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_staff_id integer := public.current_staff_id();
  v_email text := lower(btrim(coalesce(auth.email(), '')));
  v_body text := btrim(coalesce(p_body, ''));
  v_row public.work_order_messages;
begin
  if auth.uid() is null or v_email = '' then
    raise exception 'post_work_order_message: not authenticated' using errcode = '28000';
  end if;
  if v_staff_id is null then
    raise exception 'post_work_order_message: not allowed' using errcode = '42501';
  end if;
  if not public.staff_can_access_work_order(p_work_order_id) then
    raise exception 'post_work_order_message: not allowed' using errcode = '42501';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 then
    raise exception 'post_work_order_message: invalid body' using errcode = '22023';
  end if;

  insert into public.work_order_messages (
    work_order_id, author_staff_id, author_email, body
  ) values (
    p_work_order_id, v_staff_id, v_email, v_body
  )
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.post_work_order_message(uuid, text) from public, anon;
grant execute on function public.post_work_order_message(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- list_my_work_orders — add target_property_id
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
  created_at timestamptz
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
    wo.created_at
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

-- ---------------------------------------------------------------------------
-- Expenses linked to work orders
-- ---------------------------------------------------------------------------

alter table public.uk_expenses
  add column if not exists work_order_id uuid null
    references public.work_orders (id)
    on delete set null;

create index if not exists uk_expenses_work_order_id_idx
  on public.uk_expenses (work_order_id)
  where work_order_id is not null;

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
  or (
    work_order_id is not null
    and public.staff_can_access_work_order(work_order_id)
  )
);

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
  v_role_engineer text := convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8');
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_staff_id integer := public.current_staff_id();
  v_email text := lower(btrim(coalesce(auth.email(), '')));
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_wo public.work_orders;
  v_row public.uk_expenses;
  v_pending text := 'на проверке';
begin
  if auth.uid() is null or v_email = '' then
    raise exception 'engineer_submit_work_order_expense: not authenticated' using errcode = '28000';
  end if;
  if v_staff_id is null then
    raise exception 'engineer_submit_work_order_expense: not allowed' using errcode = '42501';
  end if;
  if not (
    public.has_staff_role(v_role_engineer)
    or public.has_staff_role(v_role_admin)
  ) then
    raise exception 'engineer_submit_work_order_expense: not allowed' using errcode = '42501';
  end if;
  if not public.staff_can_access_work_order(p_work_order_id) then
    raise exception 'engineer_submit_work_order_expense: not allowed' using errcode = '42501';
  end if;

  select * into v_wo from public.work_orders where id = p_work_order_id;
  if not found then
    raise exception 'engineer_submit_work_order_expense: not found' using errcode = 'P0002';
  end if;
  if v_wo.status not in ('open', 'in_progress') then
    raise exception 'engineer_submit_work_order_expense: work order closed' using errcode = '22023';
  end if;
  if v_wo.assigned_staff_id is distinct from v_staff_id
     and not public.has_staff_role(v_role_admin) then
    raise exception 'engineer_submit_work_order_expense: not assigned' using errcode = '42501';
  end if;

  if p_expense_date is null then
    raise exception 'engineer_submit_work_order_expense: date required' using errcode = '22023';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'engineer_submit_work_order_expense: amount required' using errcode = '22023';
  end if;
  if v_title is null or char_length(v_title) > 200 then
    raise exception 'engineer_submit_work_order_expense: title required' using errcode = '22023';
  end if;
  if p_photo_urls is null or cardinality(p_photo_urls) < 1 then
    raise exception 'engineer_submit_work_order_expense: receipt required' using errcode = '23514';
  end if;

  insert into public.uk_expenses (
    expense_date,
    amount,
    title,
    created_by,
    status,
    photo_urls,
    work_order_id,
    receipt_enforced
  ) values (
    p_expense_date,
    p_amount,
    v_title,
    v_email,
    v_pending,
    p_photo_urls,
    p_work_order_id,
    true
  )
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.engineer_submit_work_order_expense(uuid, date, numeric, text, text[])
  from public, anon;
grant execute on function public.engineer_submit_work_order_expense(uuid, date, numeric, text, text[])
  to authenticated;

comment on function public.engineer_submit_work_order_expense(uuid, date, numeric, text, text[]) is
  'Assignee engineer/admin submits a pending expense tied to an accessible work order. Approval unchanged.';

commit;
