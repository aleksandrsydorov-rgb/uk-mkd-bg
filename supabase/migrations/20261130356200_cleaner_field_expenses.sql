-- Cleaner may submit own field expenses («Мои расходы»), same as engineer/gardener.

begin;

create or replace function public.is_field_expense_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select
    public.has_staff_role(convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8')) -- инженер
    or public.has_staff_role(convert_from(decode('d181d0b0d0b4d0bed0b2d0bdd0b8d0ba', 'hex'), 'utf8')) -- садовник
    or public.has_staff_role(convert_from(decode('d183d0b1d0bed180d189d0b8d0ba', 'hex'), 'utf8')); -- уборщик
$fn$;

revoke all on function public.is_field_expense_staff() from public, anon;
grant execute on function public.is_field_expense_staff() to authenticated, service_role;

comment on function public.is_field_expense_staff() is
  'True when the session staff role may submit own field expenses (engineer, gardener, cleaner).';

create or replace function public.normalize_field_expense_cabinet_role(p_role text)
returns text
language sql
immutable
as $fn$
  select case btrim(coalesce(p_role, ''))
    when convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8') then p_role -- инженер
    when convert_from(decode('d181d0b0d0b4d0bed0b2d0bdd0b8d0ba', 'hex'), 'utf8') then p_role -- садовник
    when convert_from(decode('d183d0b1d0bed180d189d0b8d0ba', 'hex'), 'utf8') then p_role -- уборщик
    else null
  end;
$fn$;

revoke all on function public.normalize_field_expense_cabinet_role(text) from public, anon;
grant execute on function public.normalize_field_expense_cabinet_role(text) to authenticated, service_role;

comment on column public.uk_expenses.created_as_role is
  'Staff cabinet role used when submitting (инженер / садовник / уборщик). Isolates my-expenses per workplace.';

commit;
