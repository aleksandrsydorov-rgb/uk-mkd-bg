-- Opening expenses: clear hardcoded English opening_notes boilerplate;
-- allow admin delete of opening rows (FK to uk_expense_opening_imports).

begin;

-- Known EN boilerplate written by first-run / opening import RPCs (not locale-aware).
update public.uk_expenses as e
set opening_notes = null
where e.opening_import is true
  and btrim(coalesce(e.opening_notes, '')) = btrim(
    'Historical total from the budget year start until system accounting starts. An expense dated on the activation day is operational and is not part of this total.'
  );

-- Opening import registry must not block expense delete.
do $fix$
declare
  r record;
begin
  for r in
    select c.conname
    from pg_constraint as c
    join pg_class as t on t.oid = c.conrelid
    join pg_namespace as n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'uk_expense_opening_imports'
      and c.contype = 'f'
      and pg_get_constraintdef(c.oid) ilike '%uk_expenses%'
  loop
    execute format(
      'alter table public.uk_expense_opening_imports drop constraint %I',
      r.conname
    );
  end loop;
end
$fix$;

alter table public.uk_expense_opening_imports
  add constraint uk_expense_opening_imports_expense_id_fkey
  foreign key (expense_id)
  references public.uk_expenses (id)
  on delete cascade;

create or replace function public.admin_delete_uk_expense(p_expense_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if not public.has_staff_role('администрация') then
    raise exception 'admin_delete_uk_expense: not allowed'
      using errcode = '42501';
  end if;
  if p_expense_id is null then
    raise exception 'admin_delete_uk_expense: id required'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.inventory_asset_expense_links as l
    where l.uk_expense_id = p_expense_id
  ) then
    raise exception 'admin_delete_uk_expense: linked to inventory'
      using errcode = 'P0001';
  end if;

  delete from public.uk_expenses as e
  where e.id = p_expense_id;

  if not found then
    raise exception 'admin_delete_uk_expense: not found'
      using errcode = 'P0002';
  end if;
end;
$fn$;

revoke all on function public.admin_delete_uk_expense(bigint) from public, anon;
grant execute on function public.admin_delete_uk_expense(bigint) to authenticated;

commit;
