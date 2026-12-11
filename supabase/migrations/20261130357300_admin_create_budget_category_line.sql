-- Draft-only: create a new catalog article and attach it as a budget line.

begin;

create or replace function public.admin_create_budget_category_line(
  p_year_id uuid,
  p_name text,
  p_planned_amount_eur numeric default 0,
  p_note text default null
)
returns public.budget_lines
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_status text;
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_amount numeric := coalesce(p_planned_amount_eur, 0);
  v_sort integer;
  v_code text;
  v_cat public.budget_categories%rowtype;
  v_row public.budget_lines%rowtype;
begin
  perform public.budget_assert_admin();
  if p_year_id is null then
    raise exception 'admin_create_budget_category_line: year required'
      using errcode = '22023';
  end if;
  if v_name is null then
    raise exception 'admin_create_budget_category_line: name required'
      using errcode = '22023';
  end if;
  if v_amount < 0 then
    raise exception 'admin_create_budget_category_line: amount must be >= 0'
      using errcode = '22023';
  end if;

  select y.status into v_status
  from public.budget_years as y
  where y.id = p_year_id;
  if v_status is null then
    raise exception 'admin_create_budget_category_line: year not found'
      using errcode = 'P0002';
  end if;
  if v_status is distinct from 'draft' then
    raise exception 'admin_create_budget_category_line: only draft editable'
      using errcode = 'P0001';
  end if;

  -- Reuse existing active complex-budget article with the same RU name when present.
  select c.* into v_cat
  from public.budget_categories as c
  where c.active is true
    and coalesce(c.counts_in_complex_budget, true) is true
    and public.budget_norm_label(c.name_ru) = public.budget_norm_label(v_name)
  order by c.sort_order, c.code
  limit 1;

  if v_cat.id is null then
    select coalesce(max(c.sort_order), 0) + 10 into v_sort
    from public.budget_categories as c;

    v_code := 'usr_' || substr(md5(public.budget_norm_label(v_name) || '|' || clock_timestamp()::text), 1, 16);
    while exists (select 1 from public.budget_categories as c where c.code = v_code) loop
      v_code := 'usr_' || substr(md5(v_code || clock_timestamp()::text), 1, 16);
    end loop;

    insert into public.budget_categories (
      code, name_ru, name_en, name_bg, sort_order, active, counts_in_complex_budget
    ) values (
      v_code, v_name, '', v_name, v_sort, true, true
    )
    returning * into v_cat;
  end if;

  insert into public.budget_lines (
    year_id, category_id, planned_amount_eur, note, updated_at
  ) values (
    p_year_id,
    v_cat.id,
    v_amount,
    nullif(btrim(coalesce(p_note, '')), ''),
    now()
  )
  on conflict (year_id, category_id) do update
    set planned_amount_eur = excluded.planned_amount_eur,
        note = excluded.note,
        updated_at = now()
  returning * into v_row;

  update public.budget_years set updated_at = now() where id = p_year_id;
  return v_row;
end;
$fn$;

revoke all on function public.admin_create_budget_category_line(uuid, text, numeric, text)
  from public, anon;
grant execute on function public.admin_create_budget_category_line(uuid, text, numeric, text)
  to authenticated, service_role;

commit;
