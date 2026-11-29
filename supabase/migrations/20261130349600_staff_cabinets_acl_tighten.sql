-- Four staff cabinets: accountant must not read the personnel roster.
-- Staff SELECT: complex admin (full) or own row only (current_staff_id).

drop policy if exists staff_select on public.staff;
create policy staff_select
  on public.staff
  for select
  to authenticated
  using (
    public.has_staff_role(
      convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
    )
    or id = public.current_staff_id()
  );

comment on policy staff_select on public.staff is
  'Complex admin: full roster. Any active staff: own row only (login/profile). Accountant/engineer/etc. cannot enumerate personnel.';
