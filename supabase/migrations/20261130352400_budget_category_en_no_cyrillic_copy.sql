-- Stop treating Cyrillic name_en (copied from RU imports) as English.
-- Backfill known articles; clear fake EN copies so UI can fall back to code / real EN.

-- Known RU-only article from complex budget import → proper EN/BG labels.
update public.budget_categories
set
  name_en = 'Cleaning, partial repair',
  name_bg = coalesce(nullif(btrim(name_bg), ''), 'Почистване, частичен ремонт')
where public.budget_norm_label(name_ru) = public.budget_norm_label('Чистка, частичный ремонт')
  and (
    nullif(btrim(name_en), '') is null
    or name_en ~ '[А-Яа-яЁё]'
    or public.budget_norm_label(name_en) = public.budget_norm_label(name_ru)
  );

-- Clear Cyrillic-only name_en that merely duplicates name_ru (import pollution).
update public.budget_categories
set name_en = ''
where name_en is not null
  and btrim(name_en) <> ''
  and name_en ~ '[А-Яа-яЁё]'
  and name_en !~ '[A-Za-z]'
  and public.budget_norm_label(name_en) = public.budget_norm_label(name_ru);

update public.budget_categories
set group_name_en = ''
where group_name_en is not null
  and btrim(group_name_en) <> ''
  and group_name_en ~ '[А-Яа-яЁё]'
  and group_name_en !~ '[A-Za-z]'
  and public.budget_norm_label(group_name_en) = public.budget_norm_label(coalesce(group_name_ru, ''));

update public.budget_categories
set subgroup_name_en = ''
where subgroup_name_en is not null
  and btrim(subgroup_name_en) <> ''
  and subgroup_name_en ~ '[А-Яа-яЁё]'
  and subgroup_name_en !~ '[A-Za-z]'
  and public.budget_norm_label(subgroup_name_en) = public.budget_norm_label(coalesce(subgroup_name_ru, ''));

-- Guard future inserts/updates: do not keep Cyrillic duplicates in *_en fields.
create or replace function public.budget_categories_en_script_guard()
returns trigger
language plpgsql
set search_path to ''
as $fn$
begin
  if new.name_en is not null
     and btrim(new.name_en) <> ''
     and new.name_en ~ '[А-Яа-яЁё]'
     and new.name_en !~ '[A-Za-z]'
     and public.budget_norm_label(new.name_en) = public.budget_norm_label(coalesce(new.name_ru, '')) then
    new.name_en := '';
  end if;
  if new.group_name_en is not null
     and btrim(new.group_name_en) <> ''
     and new.group_name_en ~ '[А-Яа-яЁё]'
     and new.group_name_en !~ '[A-Za-z]'
     and public.budget_norm_label(new.group_name_en) =
         public.budget_norm_label(coalesce(new.group_name_ru, '')) then
    new.group_name_en := '';
  end if;
  if new.subgroup_name_en is not null
     and btrim(new.subgroup_name_en) <> ''
     and new.subgroup_name_en ~ '[А-Яа-яЁё]'
     and new.subgroup_name_en !~ '[A-Za-z]'
     and public.budget_norm_label(new.subgroup_name_en) =
         public.budget_norm_label(coalesce(new.subgroup_name_ru, '')) then
    new.subgroup_name_en := '';
  end if;
  return new;
end;
$fn$;

drop trigger if exists trg_budget_categories_en_script_guard on public.budget_categories;
create trigger trg_budget_categories_en_script_guard
  before insert or update of name_en, name_ru, group_name_en, group_name_ru, subgroup_name_en, subgroup_name_ru
  on public.budget_categories
  for each row
  execute function public.budget_categories_en_script_guard();
