-- Admin/accountant explanation when publishing a UK expense (+ allow accountant to publish).

alter table public.uk_expenses
  add column if not exists approval_note text;

comment on column public.uk_expenses.approval_note is
  'Administrator/accountant explanation when publishing: what the work was and what the expense relates to.';

create or replace function public.can_approve_uk_expenses()
returns boolean
language sql
stable
security definer
set search_path to ''
as $fn$
  select public.has_staff_role('администрация')
      or public.has_staff_role('бухгалтер');
$fn$;

revoke all on function public.can_approve_uk_expenses() from public, anon;
grant execute on function public.can_approve_uk_expenses() to authenticated;

-- Accountant may publish (USING still limits them to unpublished rows; WITH CHECK allows transition).
drop policy if exists uk_expenses_staff_update on public.uk_expenses;
create policy uk_expenses_staff_update
on public.uk_expenses
for update
to authenticated
using (
  public.has_staff_role('администрация')
  or (
    public.has_staff_role('бухгалтер')
    and not public.uk_expense_is_published(status)
  )
)
with check (
  public.has_staff_role('администрация')
  or public.has_staff_role('бухгалтер')
);
