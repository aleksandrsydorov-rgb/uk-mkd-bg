-- Track staff resubmit after admin return so the admin registry can highlight the row.

begin;

alter table public.uk_expenses
  add column if not exists resubmitted_at timestamptz null;

comment on column public.uk_expenses.resubmitted_at is
  'Set when field staff resubmits after «на исправлении»; cleared on return/publish.';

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
  v_wo public.work_orders%rowtype;
  v_was_returned boolean := false;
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
  if v_row.status is distinct from v_returned
     and v_row.status is distinct from v_pending then
    raise exception 'engineer_resubmit_expense: not editable' using errcode = '22023';
  end if;

  v_was_returned := v_row.status = v_returned;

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

  if p_work_order_id is not null then
    select * into v_wo from public.work_orders as w where w.id = p_work_order_id;
    if not found then
      raise exception 'engineer_resubmit_expense: work order not found' using errcode = 'P0002';
    end if;
    if v_property_id is null then
      v_property_id := v_wo.target_property_id;
    end if;
  elsif v_property_id is null then
    v_property_id := v_row.property_id;
  end if;

  if v_cat.counts_in_complex_budget is false then
    v_common := false;
    if v_property_id is null then
      raise exception 'engineer_resubmit_expense: client expense requires apartment'
        using errcode = '22023';
    end if;
  end if;

  if v_common then
    v_property_id := null;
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
    review_note = case
      when v_was_returned then null
      else e.review_note
    end,
    resubmitted_at = case
      when v_was_returned then timezone('utc', now())
      else e.resubmitted_at
    end,
    approved_at = null,
    approved_by = null
  where e.id = p_expense_id
  returning * into v_row;

  return v_row;
end;
$fn$;

comment on function public.engineer_resubmit_expense(
  bigint, date, numeric, text, uuid, text[], text, uuid, bigint, boolean, boolean
) is
  'Owner (field staff) may update own expense while на проверке or на исправлении; apartment inherits from work order when omitted; sets resubmitted_at after return.';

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
    approved_at = null,
    resubmitted_at = null
  where id = p_expense_id
  returning * into v_row;

  return v_row;
end;
$fn$;

revoke all on function public.admin_return_uk_expense(bigint, text) from public, anon;
grant execute on function public.admin_return_uk_expense(bigint, text) to authenticated;

commit;
