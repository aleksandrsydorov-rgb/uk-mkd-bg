-- Engineer picks only client vs complex; admin assigns the real budget article on review.
-- complex_unassigned = placeholder for «расходы комплекса» until admin sets a cost article.

begin;

insert into public.budget_categories (
  code,
  name_ru,
  name_en,
  name_bg,
  sort_order,
  active,
  group_code,
  group_name_ru,
  group_name_en,
  group_name_bg,
  counts_in_complex_budget
)
values (
  'complex_unassigned',
  'Расходы комплекса (статья не назначена)',
  'Complex expenses (article not assigned)',
  'Разходи на комплекса (статията не е назначена)',
  96,
  true,
  'complex_pending',
  'На проверке',
  'Pending review',
  'За проверка',
  true
)
on conflict (code) do update
set name_ru = excluded.name_ru,
    name_en = excluded.name_en,
    name_bg = excluded.name_bg,
    sort_order = excluded.sort_order,
    active = true,
    group_code = excluded.group_code,
    group_name_ru = excluded.group_name_ru,
    group_name_en = excluded.group_name_en,
    group_name_bg = excluded.group_name_bg,
    counts_in_complex_budget = true;

-- Work-order quick expense: complex kind placeholder (admin assigns article on review).
drop function if exists public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[]
);
drop function if exists public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[], boolean
);

create or replace function public.engineer_submit_work_order_expense(
  p_work_order_id uuid,
  p_expense_date date,
  p_amount numeric,
  p_title text,
  p_photo_urls text[] default array[]::text[],
  p_receipt_absent boolean default false,
  p_expense_kind text default 'complex'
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
    coalesce(p_receipt_absent, false)
  );
end;
$fn$;

revoke all on function public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[], boolean, text
) from public, anon;
grant execute on function public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[], boolean, text
) to authenticated;

comment on function public.engineer_submit_work_order_expense(
  uuid, date, numeric, text, text[], boolean, text
) is
  'Quick WO expense: p_expense_kind client|complex. Complex uses complex_unassigned until admin assigns article.';

commit;
