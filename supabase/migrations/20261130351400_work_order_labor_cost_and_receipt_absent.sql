-- Work-order labor cost on complete + operational expense without receipt (document absent).

begin;

-- ---------------------------------------------------------------------------
-- work_orders.labor_cost_eur
-- ---------------------------------------------------------------------------
alter table public.work_orders
  add column if not exists labor_cost_eur numeric(12, 2);

alter table public.work_orders
  drop constraint if exists work_orders_labor_cost_eur_chk;

alter table public.work_orders
  add constraint work_orders_labor_cost_eur_chk
  check (labor_cost_eur is null or labor_cost_eur >= 0);

comment on column public.work_orders.labor_cost_eur is
  'Labor / work cost entered by assignee on complete (EUR).';

-- ---------------------------------------------------------------------------
-- uk_expenses.receipt_absent
-- ---------------------------------------------------------------------------
alter table public.uk_expenses
  add column if not exists receipt_absent boolean not null default false;

comment on column public.uk_expenses.receipt_absent is
  'When true, operational expense was submitted without a receipt (document missing).';

-- ---------------------------------------------------------------------------
-- Receipt trigger: allow empty photo_urls when receipt_absent
-- ---------------------------------------------------------------------------
create or replace function public.uk_expenses_require_operational_receipt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_opening boolean;
  v_url text;
  v_ok integer := 0;
  v_bad integer := 0;
begin
  v_opening := coalesce(new.opening_import, false)
    and exists (
      select 1
      from ux_guard.uk_expense_origin as o
      where o.backend_pid = pg_backend_pid()
        and o.kind = 'opening'
    );

  if tg_op = 'INSERT' then
    if v_opening then
      new.receipt_enforced := false;
      new.receipt_absent := false;
      delete from ux_guard.uk_expense_origin
      where backend_pid = pg_backend_pid();
      return new;
    end if;
    new.receipt_enforced := true;
  elsif coalesce(old.receipt_enforced, false) then
    new.receipt_enforced := true;
  else
    return new;
  end if;

  -- Document missing: no files; cannot mix with uploaded receipts.
  if coalesce(new.receipt_absent, false) then
    if new.photo_urls is not null and cardinality(new.photo_urls) > 0 then
      raise exception 'uk_expenses: receipt absent conflicts with files'
        using errcode = '23514';
    end if;
    new.photo_urls := coalesce(new.photo_urls, array[]::text[]);
    return new;
  end if;

  if new.photo_urls is null or cardinality(new.photo_urls) = 0 then
    if tg_op = 'UPDATE' then
      raise exception 'uk_expenses: receipt unlink blocked'
        using errcode = '23514';
    end if;
    raise exception 'uk_expenses: receipt required'
      using errcode = '23514';
  end if;

  foreach v_url in array new.photo_urls loop
    if ux_guard.uk_expense_receipt_exists(v_url) then
      v_ok := v_ok + 1;
    else
      v_bad := v_bad + 1;
    end if;
  end loop;

  if v_bad > 0 or v_ok < 1 then
    raise exception 'uk_expenses: receipt required'
      using errcode = '23514';
  end if;

  return new;
end;
$fn$;

revoke all on function public.uk_expenses_require_operational_receipt() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- complete_work_order: require labor cost
-- ---------------------------------------------------------------------------
drop function if exists public.complete_work_order(uuid, text);

create or replace function public.complete_work_order(
  p_work_order_id uuid,
  p_completion_note text default null,
  p_labor_cost_eur numeric default null
)
returns public.work_orders
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_staff_id bigint;
  v_row public.work_orders%rowtype;
  v_note text;
  v_labor numeric;
  v_sub public.internet_subscriptions%rowtype;
  v_today date := public.tariff_sofia_today();
begin
  if auth.uid() is null then
    raise exception 'complete_work_order: not authenticated' using errcode = '28000';
  end if;
  v_staff_id := public.current_staff_id();
  if v_staff_id is null then
    raise exception 'complete_work_order: not allowed' using errcode = '42501';
  end if;

  select wo.* into v_row
  from public.work_orders as wo
  where wo.id = p_work_order_id
  for update;

  if not found then
    raise exception 'complete_work_order: not found or not completable' using errcode = 'P0002';
  end if;

  if v_row.assigned_staff_id is distinct from v_staff_id then
    raise exception 'complete_work_order: not allowed' using errcode = '42501';
  end if;

  if v_row.status = 'completed' then
    return v_row;
  end if;

  if v_row.status <> 'in_progress' then
    raise exception 'complete_work_order: not found or not completable' using errcode = 'P0002';
  end if;

  v_labor := round(coalesce(p_labor_cost_eur, -1)::numeric, 2);
  if v_labor is null or v_labor < 0 then
    raise exception 'complete_work_order: labor cost required'
      using errcode = '22023';
  end if;

  v_note := nullif(btrim(coalesce(p_completion_note, '')), '');

  update public.work_orders as wo
     set status = 'completed',
         completion_note = coalesce(v_note, wo.completion_note),
         labor_cost_eur = v_labor,
         completed_at = now(),
         updated_at = now(),
         updated_by = auth.uid()
   where wo.id = v_row.id
  returning * into v_row;

  if v_row.request_id is not null then
    update public.requests as r
       set status = 'выполнена'
     where r.id = v_row.request_id
       and r.status in ('новая', 'в работе');
  end if;

  if v_row.internet_subscription_id is not null and v_row.internet_action is not null then
    select s.* into v_sub
    from public.internet_subscriptions as s
    where s.id = v_row.internet_subscription_id
    for update;

    if found then
      if v_row.internet_action = 'enable'
         and v_sub.status = 'pending_enable' then
        update public.internet_subscriptions as s
           set status = 'active',
               period_start = coalesce(s.period_start, v_today),
               period_end = null,
               pending_days = null,
               disable_reason = null,
               billing_day = coalesce(s.billing_day, public.internet_billing_day_from_date(v_today)),
               billing_anchor_date = coalesce(s.billing_anchor_date, v_today),
               next_charge_on = coalesce(
                 s.next_charge_on,
                 public.internet_add_one_month(coalesce(s.billing_anchor_date, v_today))
               ),
               updated_at = now()
         where s.id = v_sub.id;
      elsif v_row.internet_action = 'disable'
            and v_sub.status = 'pending_disable' then
        update public.internet_subscriptions as s
           set status = 'inactive',
               pending_days = null,
               period_end = v_today,
               billing_day = null,
               next_charge_on = null,
               updated_at = now()
         where s.id = v_sub.id;
      end if;
    end if;
  end if;

  return v_row;
end;
$fn$;

revoke all on function public.complete_work_order(uuid, text, numeric) from public, anon;
grant execute on function public.complete_work_order(uuid, text, numeric) to authenticated;

comment on function public.complete_work_order(uuid, text, numeric) is
  'Complete assigned work order; labor_cost_eur required (>= 0).';

-- ---------------------------------------------------------------------------
-- list_my_work_orders: expose labor_cost_eur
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
  labor_cost_eur numeric,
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
    wo.labor_cost_eur,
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
-- engineer_submit_expense / resubmit: p_receipt_absent
-- ---------------------------------------------------------------------------
drop function if exists public.engineer_submit_expense(
  date, numeric, text, uuid, text[], text, uuid, bigint, boolean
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
  p_receipt_absent boolean default false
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
  v_cat public.budget_categories%rowtype;
  v_absent boolean := coalesce(p_receipt_absent, false);
  v_photos text[] := coalesce(p_photo_urls, array[]::text[]);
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
    receipt_absent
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
    v_absent
  )
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.engineer_submit_expense(
  date, numeric, text, uuid, text[], text, uuid, bigint, boolean, boolean
) from public, anon;
grant execute on function public.engineer_submit_expense(
  date, numeric, text, uuid, text[], text, uuid, bigint, boolean, boolean
) to authenticated;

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
  p_common_area boolean default false,
  p_receipt_absent boolean default false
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
  v_property_id bigint := p_property_id;
  v_cat public.budget_categories%rowtype;
  v_absent boolean := coalesce(p_receipt_absent, false);
  v_photos text[] := coalesce(p_photo_urls, array[]::text[]);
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

  if v_absent then
    v_photos := array[]::text[];
  elsif cardinality(v_photos) < 1 then
    raise exception 'engineer_resubmit_expense: receipt required' using errcode = '23514';
  end if;

  select * into v_cat
  from public.budget_categories as bc
  where bc.id = p_budget_category_id and bc.active is true;
  if not found then
    raise exception 'engineer_resubmit_expense: invalid budget category' using errcode = '22023';
  end if;

  if v_cat.counts_in_complex_budget is false then
    v_common := false;
    if v_property_id is null then
      raise exception 'engineer_resubmit_expense: client expense requires apartment'
        using errcode = '22023';
    end if;
  end if;

  if v_property_id is not null
     and not exists (select 1 from public.properties as p where p.id = v_property_id) then
    raise exception 'engineer_resubmit_expense: property not found' using errcode = 'P0002';
  end if;

  update public.uk_expenses as e
  set
    expense_date = p_expense_date,
    amount = round(p_amount::numeric, 2),
    title = v_title,
    description = v_desc,
    status = v_pending,
    photo_urls = v_photos,
    budget_category_id = p_budget_category_id,
    work_order_id = p_work_order_id,
    property_id = v_property_id,
    common_area = v_common,
    receipt_absent = v_absent,
    review_note = null,
    approved_at = null,
    approved_by = null
  where e.id = p_expense_id
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.engineer_resubmit_expense(
  bigint, date, numeric, text, uuid, text[], text, uuid, bigint, boolean, boolean
) from public, anon;
grant execute on function public.engineer_resubmit_expense(
  bigint, date, numeric, text, uuid, text[], text, uuid, bigint, boolean, boolean
) to authenticated;

-- Work-order quick expense path (delegates to engineer_submit_expense)
drop function if exists public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[]
);

create or replace function public.engineer_submit_work_order_expense(
  p_work_order_id uuid,
  p_expense_date date,
  p_amount numeric,
  p_title text,
  p_photo_urls text[] default array[]::text[],
  p_receipt_absent boolean default false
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
    false,
    coalesce(p_receipt_absent, false)
  );
end;
$fn$;

revoke all on function public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[], boolean
) from public, anon;
grant execute on function public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[], boolean
) to authenticated;

commit;
