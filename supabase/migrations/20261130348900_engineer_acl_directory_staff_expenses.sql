-- =============================================================================
-- Engineer ACL: redact Book PII in property directory, tighten staff/expenses
-- SELECT, gate ownership_change_book_owners_json for non-finance/non-owner.
-- Does NOT change admin/accountant full access or owner Book/transfer paths.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- 1) Property directory — engineer: also null Book roster / approval PII
-- ---------------------------------------------------------------------------

create or replace function public.list_staff_property_directory()
returns setof public.properties
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_role_accountant text := convert_from(decode('d0b1d183d185d0b3d0b0d0bbd182d0b5d180', 'hex'), 'utf8');
  v_role_engineer text := convert_from(decode('d0b8d0bdd0b6d0b5d0bdd0b5d180', 'hex'), 'utf8');
  v_finance boolean := public.has_staff_role(v_role_admin)
    or public.has_staff_role(v_role_accountant);
  v_engineer boolean := public.has_staff_role(v_role_engineer);
begin
  if not (v_finance or v_engineer) then
    return;
  end if;

  if v_finance then
    return query
    select p.*
    from public.properties as p
    order by p.apartment_number, p.id;
    return;
  end if;

  -- Engineer: operational identity retained; owner / Book / fee PII redacted.
  return query
  select (jsonb_populate_record(
    null::public.properties,
    to_jsonb(p) || jsonb_build_object(
      'area_sqm', null,
      'owner_name', null,
      'owner_phone', null,
      'owner_email', null,
      'debt', null,
      'overpayment', null,
      'pet_info', null,
      'owner_type', null,
      'company_name', null,
      'occupant_kind', null,
      'occupant_name', null,
      'occupant_phone', null,
      'occupant_email', null,
      'occupant_until', null,
      'purpose', null,
      'ideal_parts_percent', null,
      'ideal_parts_source', null,
      'ideal_parts_note', null,
      'ideal_parts_meeting_ref', null,
      'owner_user_management_agreement', null,
      'ownership_type', null,
      'book_card_approved_roster', null,
      'book_card_approved_by', null,
      'book_card_approved_at', null
    )
  )).*
  from public.properties as p
  order by p.apartment_number, p.id;
end;
$fn$;

revoke all on function public.list_staff_property_directory() from public, anon;
grant execute on function public.list_staff_property_directory() to authenticated;
grant execute on function public.list_staff_property_directory() to service_role;

comment on function public.list_staff_property_directory() is
  'Staff property directory. Finance roles: full row. Engineer: operational fields; owner/Book/fee PII null.';

-- ---------------------------------------------------------------------------
-- 2) Book owners JSON — admin/accountant/owner only (engineer gets [])
-- ---------------------------------------------------------------------------

create or replace function public.ownership_change_book_owners_json(p_property_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_role_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_role_accountant text := convert_from(decode('d0b1d183d185d0b3d0b0d0bbd182d0b5d180', 'hex'), 'utf8');
  v_allowed boolean;
  v_out jsonb;
begin
  if p_property_id is null then
    return '[]'::jsonb;
  end if;

  v_allowed :=
    public.has_staff_role(v_role_admin)
    or public.has_staff_role(v_role_accountant)
    or public.owns_property(p_property_id);

  if not coalesce(v_allowed, false) then
    return '[]'::jsonb;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'entity_kind', r.entity_kind,
        'first_name', r.first_name,
        'middle_name', r.middle_name,
        'last_name', r.last_name,
        'entity_name', r.entity_name,
        'eik_bulstat', r.eik_bulstat,
        'email', lower(btrim(coalesce(r.email, ''))),
        'ownership_share_percent', r.ownership_share_percent,
        'ideal_parts_percent', r.ideal_parts_percent,
        'admin_status', r.admin_status,
        'voting_eligible', r.voting_eligible
      )
      order by r.id
    ),
    '[]'::jsonb
  )
  into v_out
  from public.property_registry_people as r
  where r.property_id = p_property_id
    and r.relation_type = 'owner'
    and r.deregistered_at is null;

  return coalesce(v_out, '[]'::jsonb);
end;
$fn$;

revoke all on function public.ownership_change_book_owners_json(bigint) from public, anon;
grant execute on function public.ownership_change_book_owners_json(bigint) to authenticated;
grant execute on function public.ownership_change_book_owners_json(bigint) to service_role;

comment on function public.ownership_change_book_owners_json(bigint) is
  'Active Book owners JSON for a property. Allowed: administration, accountant, property owner. Others: [].';

-- ---------------------------------------------------------------------------
-- 3) staff SELECT — finance roles see all; other staff see only self
-- ---------------------------------------------------------------------------

drop policy if exists staff_select on public.staff;
create policy staff_select
on public.staff
for select
to authenticated
using (
  public.has_staff_role(convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8'))
  or public.has_staff_role(convert_from(decode('d0b1d183d185d0b3d0b0d0bbd182d0b5d180', 'hex'), 'utf8'))
  or id = public.current_staff_id()
);

-- ---------------------------------------------------------------------------
-- 4) uk_expenses SELECT — finance full; owners published; other staff own only
-- ---------------------------------------------------------------------------

drop policy if exists uk_expenses_owner_staff_select on public.uk_expenses;
create policy uk_expenses_owner_staff_select
on public.uk_expenses
for select
to authenticated
using (
  public.has_staff_role(convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8'))
  or public.has_staff_role(convert_from(decode('d0b1d183d185d0b3d0b0d0bbd182d0b5d180', 'hex'), 'utf8'))
  or (
    public.is_owner()
    and public.uk_expense_is_published(status)
  )
  or (
    public.is_staff()
    and created_by is not null
    and lower(btrim(created_by)) = lower(btrim(coalesce(auth.email(), '')))
  )
);

commit;
