-- Fix typos in budget article labels (catalog-wide rename).

begin;

create or replace function public.admin_rename_budget_category(
  p_category_id uuid,
  p_name text
)
returns public.budget_categories
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_row public.budget_categories%rowtype;
begin
  perform public.budget_assert_admin();
  if p_category_id is null then
    raise exception 'admin_rename_budget_category: category required'
      using errcode = '22023';
  end if;
  if v_name is null then
    raise exception 'admin_rename_budget_category: name required'
      using errcode = '22023';
  end if;

  update public.budget_categories as c
  set
    name_ru = v_name,
    name_bg = v_name,
    -- Keep EN empty when it was blank/Cyrillic copy; do not invent Latin.
    name_en = case
      when coalesce(nullif(btrim(c.name_en), ''), '') = '' then ''
      when c.name_en ~ '[А-Яа-яЁё]' and c.name_en !~ '[A-Za-z]' then ''
      else c.name_en
    end
  where c.id = p_category_id
  returning * into v_row;

  if v_row.id is null then
    raise exception 'admin_rename_budget_category: category not found'
      using errcode = 'P0002';
  end if;

  return v_row;
end;
$fn$;

revoke all on function public.admin_rename_budget_category(uuid, text) from public, anon;
grant execute on function public.admin_rename_budget_category(uuid, text)
  to authenticated, service_role;

commit;
