-- Separate first card approval from object ideal / vote weight.
-- - Approve may succeed with null ideal_parts_percent (other gates unchanged)
-- - Vote weight stays null without ideal; gm_write_vote / freeze already block
-- - Cabinet access_ready no longer requires object ideal (voting still does)
-- - Does not invent 0 or area-derived ideal; one-time approve unchanged

begin;

-- Access: approved (or legacy) + owner fields — not object ideal.
create or replace function public.property_book_owner_row_access_ready(
  p_owner public.property_registry_people
)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_prop public.properties%rowtype;
begin
  if p_owner.relation_type is distinct from 'owner' then
    return false;
  end if;
  if p_owner.deregistered_at is not null then
    return false;
  end if;
  if coalesce(p_owner.voting_eligible, false) is not true then
    return false;
  end if;
  if nullif(btrim(coalesce(p_owner.email, '')), '') is null
     or position('@' in p_owner.email) = 0 then
    return false;
  end if;
  if p_owner.ownership_share_percent is null or p_owner.ownership_share_percent <= 0 then
    return false;
  end if;

  select p.* into v_prop
  from public.properties as p
  where p.id = p_owner.property_id;
  if not found then
    return false;
  end if;

  if v_prop.book_card_approved_at is null
     and coalesce(v_prop.book_card_legacy_access, false) is not true then
    return false;
  end if;

  -- Object ideal is a voting gate, not a cabinet-access gate.
  if v_prop.ownership_type is null
     or v_prop.ownership_type not in ('sole', 'shared') then
    return false;
  end if;

  if p_owner.entity_kind = 'legal_entity' then
    if nullif(btrim(coalesce(p_owner.entity_name, '')), '') is null then
      return false;
    end if;
    if nullif(btrim(coalesce(p_owner.eik_bulstat, '')), '') is null then
      return false;
    end if;
  elsif p_owner.entity_kind = 'natural_person' then
    if nullif(btrim(coalesce(p_owner.first_name, '')), '') is null
       or nullif(btrim(coalesce(p_owner.last_name, '')), '') is null then
      return false;
    end if;
  elsif p_owner.entity_kind = 'sole_trader' then
    if nullif(btrim(coalesce(p_owner.entity_name, '')), '') is null
       and (
         nullif(btrim(coalesce(p_owner.first_name, '')), '') is null
         or nullif(btrim(coalesce(p_owner.last_name, '')), '') is null
       ) then
      return false;
    end if;
  else
    return false;
  end if;

  return true;
end;
$fn$;

-- Approve: ignore soft object_ideal_parts_required only.
create or replace function public.admin_approve_property_book_card(
  p_property_id bigint,
  p_expected_version integer default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_actor text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_prop public.properties%rowtype;
  v_validation jsonb;
  v_roster jsonb;
  v_owners jsonb;
  v_approved_at timestamptz;
  v_new_version integer;
  v_snapshot jsonb;
  v_errors jsonb;
  v_warnings jsonb;
  v_warn_filtered jsonb;
  v_block boolean;
begin
  perform public.admin_assert_book_admin();
  if v_actor is null then
    raise exception 'admin_approve_property_book_card: not authenticated'
      using errcode = '28000';
  end if;

  select p.* into v_prop
  from public.properties as p
  where p.id = p_property_id
  for update;
  if not found then
    raise exception 'admin_approve_property_book_card: not found' using errcode = 'P0002';
  end if;
  if v_prop.book_card_approved_at is not null then
    raise exception 'admin_approve_property_book_card: already_approved'
      using errcode = 'P0001';
  end if;
  if p_expected_version is not null
     and p_expected_version is distinct from v_prop.book_card_version then
    raise exception 'admin_approve_property_book_card: stale_card_version'
      using errcode = 'P0001';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'entity_kind', r.entity_kind,
    'first_name', r.first_name,
    'middle_name', r.middle_name,
    'last_name', r.last_name,
    'entity_name', r.entity_name,
    'eik_bulstat', r.eik_bulstat,
    'email', r.email,
    'phone', r.phone,
    'ownership_share_percent', r.ownership_share_percent,
    'ideal_parts_percent', r.ideal_parts_percent
  ) order by r.id), '[]'::jsonb)
    into v_owners
  from public.property_registry_people as r
  where r.property_id = p_property_id
    and r.relation_type = 'owner'
    and r.deregistered_at is null;

  v_validation := public.property_book_validate_owners_payload(
    v_prop.purpose,
    v_prop.area_sqm,
    v_prop.ideal_parts_percent,
    v_prop.ownership_type,
    v_owners
  );

  v_errors := coalesce(v_validation -> 'errors', '[]'::jsonb);
  v_warnings := coalesce(v_validation -> 'warnings', '[]'::jsonb);
  select coalesce(jsonb_agg(value), '[]'::jsonb)
    into v_warn_filtered
  from jsonb_array_elements_text(v_warnings) as t(value)
  where value is distinct from 'object_ideal_parts_required';

  v_block := jsonb_array_length(v_errors) > 0
    or jsonb_array_length(v_warn_filtered) > 0;
  if v_block then
    raise exception 'admin_approve_property_book_card: validation_failed %',
      jsonb_set(
        jsonb_set(v_validation, '{warnings}', v_warn_filtered, true),
        '{ok}', 'false'::jsonb, true
      )
      using errcode = 'P0001';
  end if;

  v_roster := v_owners;
  v_approved_at := now();
  v_new_version := v_prop.book_card_version + 1;
  v_snapshot := jsonb_build_object(
    'apartment_number', v_prop.apartment_number,
    'section_code', v_prop.section_code,
    'block_code', v_prop.block_code,
    'floor', v_prop.floor,
    'purpose', v_prop.purpose,
    'area_sqm', v_prop.area_sqm,
    'living_area_sqm', v_prop.living_area_sqm,
    'ideal_parts_percent', v_prop.ideal_parts_percent,
    'ideal_parts_source', v_prop.ideal_parts_source,
    'ownership_type', v_prop.ownership_type,
    'book_card_version_before', v_prop.book_card_version,
    'book_card_version', v_new_version,
    'book_card_legacy_access', coalesce(v_prop.book_card_legacy_access, false),
    'object_ideal_deferred', v_prop.ideal_parts_percent is null
  );

  update public.properties as p
     set book_card_approved_at = v_approved_at,
         book_card_approved_by = v_actor,
         book_card_approved_roster = v_roster,
         book_card_version = v_new_version,
         book_review_required = false
   where p.id = p_property_id
     and p.book_card_approved_at is null;
  if not found then
    raise exception 'admin_approve_property_book_card: already_approved'
      using errcode = 'P0001';
  end if;

  perform public.log_property_change(
    p_property_id, 'book_ui', 'book', 'update',
    jsonb_build_object(
      'kind', 'card_approved',
      'approved_by', v_actor,
      'approved_at', v_approved_at,
      'book_card_version', v_new_version,
      'property_snapshot', v_snapshot,
      'roster', v_roster,
      'validation', v_validation,
      'object_ideal_deferred', v_prop.ideal_parts_percent is null
    ),
    'property_book_card_approved'
  );

  return jsonb_build_object(
    'ok', true,
    'property_id', p_property_id,
    'book_card_approved_at', v_approved_at,
    'book_card_approved_by', v_actor,
    'book_card_version', v_new_version,
    'roster', v_roster,
    'invite_sent', false,
    'object_ideal_deferred', v_prop.ideal_parts_percent is null
  );
end;
$fn$;

revoke all on function public.admin_approve_property_book_card(bigint, integer) from public, anon;
grant execute on function public.admin_approve_property_book_card(bigint, integer) to authenticated;
grant execute on function public.admin_approve_property_book_card(bigint, integer) to service_role;

create or replace function public.admin_approve_property_book_card(p_property_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
begin
  return public.admin_approve_property_book_card(p_property_id, null);
end;
$fn$;
revoke all on function public.admin_approve_property_book_card(bigint) from public, anon;
grant execute on function public.admin_approve_property_book_card(bigint) to authenticated;

-- UI approval_blockers: exclude soft object ideal (still returned in validation.warnings).
create or replace function public.admin_get_property_book(p_property_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_prop public.properties%rowtype;
  v_owners jsonb;
  v_validation jsonb;
  v_blockers jsonb;
begin
  perform public.admin_assert_book_admin();
  select p.* into v_prop
  from public.properties as p
  where p.id = p_property_id;
  if not found then
    raise exception 'admin_get_property_book: not found'
      using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(to_jsonb(o) order by o.id), '[]'::jsonb)
    into v_owners
  from public.property_book_active_owners(p_property_id) as o;

  v_validation := public.property_book_validate(p_property_id);

  if v_prop.book_card_approved_at is not null then
    v_blockers := '[]'::jsonb;
  else
    select coalesce(jsonb_agg(elem), '[]'::jsonb)
      into v_blockers
    from (
      select elem
      from jsonb_array_elements(
        coalesce(v_validation -> 'errors', '[]'::jsonb)
        || coalesce(v_validation -> 'warnings', '[]'::jsonb)
      ) as e(elem)
      where elem #>> '{}' is distinct from 'object_ideal_parts_required'
    ) as q;
  end if;

  return jsonb_build_object(
    'property', jsonb_build_object(
      'id', v_prop.id,
      'apartment_number', v_prop.apartment_number,
      'floor', v_prop.floor,
      'section_code', v_prop.section_code,
      'block_code', v_prop.block_code,
      'purpose', v_prop.purpose,
      'area_sqm', v_prop.area_sqm,
      'living_area_sqm', v_prop.living_area_sqm,
      'ideal_parts_percent', v_prop.ideal_parts_percent,
      'ideal_parts_source', v_prop.ideal_parts_source,
      'ideal_parts_note', v_prop.ideal_parts_note,
      'ideal_parts_meeting_ref', v_prop.ideal_parts_meeting_ref,
      'ownership_type', v_prop.ownership_type,
      'owner_email', v_prop.owner_email,
      'owner_name', v_prop.owner_name,
      'owner_phone', v_prop.owner_phone,
      'book_card_approved_at', v_prop.book_card_approved_at,
      'book_card_approved_by', v_prop.book_card_approved_by,
      'book_card_approved_roster', v_prop.book_card_approved_roster,
      'book_card_version', v_prop.book_card_version,
      'book_card_approved', v_prop.book_card_approved_at is not null,
      'book_card_legacy_access', coalesce(v_prop.book_card_legacy_access, false),
      'book_review_required', coalesce(v_prop.book_review_required, false)
    ),
    'owners', v_owners,
    'validation', v_validation,
    'approval_blockers', v_blockers
  );
end;
$fn$;

revoke all on function public.admin_get_property_book(bigint) from public, anon;
grant execute on function public.admin_get_property_book(bigint) to authenticated;
grant execute on function public.admin_get_property_book(bigint) to service_role;

commit;
