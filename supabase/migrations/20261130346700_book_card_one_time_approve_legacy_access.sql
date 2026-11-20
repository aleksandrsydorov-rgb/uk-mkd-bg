-- One-time Book card approval + legacy cabinet access without fake first-approve.
-- - Real approval only via admin_approve_property_book_card (once; concurrent-safe)
-- - History stores approver, timestamp, book_card_version, property+roster snapshot
-- - Fake migration:preexisting_access markers cleared → book_card_legacy_access
-- - Legacy access keeps owns_property/access_ready; invites still need real approval
-- - Approved cards stay approved after edit / access-email / transfer (no re-clarify)

begin;

alter table public.properties
  add column if not exists book_card_legacy_access boolean not null default false;

comment on column public.properties.book_card_legacy_access is
  'Cabinet access existed before first-approval scheme. Preserves access without inventing a first-approval event. Distinct from book_card_approved_at.';

comment on column public.properties.book_card_approved_at is
  'First admin approval of Book source card (once per property lifetime). Null = not formally approved. Distinct from book_card_legacy_access and book_review_required.';

-- Undo fictitious first-approval from 464 backfill; keep access via legacy flag.
-- Only rows stamped migration:preexisting_access — do not invent approval or
-- broaden grandfathering to every card with an email.
update public.properties as p
   set book_card_legacy_access = true,
       book_card_approved_at = null,
       book_card_approved_by = null,
       book_card_approved_roster = null
 where p.book_card_approved_by = 'migration:preexisting_access';

create or replace function public.property_book_card_is_approved(p_property_id bigint)
returns boolean
language sql
stable
security definer
set search_path to ''
as $fn$
  select exists (
    select 1
    from public.properties as p
    where p.id = p_property_id
      and p.book_card_approved_at is not null
  );
$fn$;

revoke all on function public.property_book_card_is_approved(bigint) from public, anon;
grant execute on function public.property_book_card_is_approved(bigint) to authenticated;
grant execute on function public.property_book_card_is_approved(bigint) to service_role;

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

  -- Formal first approval OR grandfathered pre-scheme cabinet access.
  if v_prop.book_card_approved_at is null
     and coalesce(v_prop.book_card_legacy_access, false) is not true then
    return false;
  end if;

  if v_prop.ideal_parts_percent is null then
    return false;
  end if;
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

-- One-time approve: FOR UPDATE + atomic UPDATE … WHERE approved_at IS NULL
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
  if coalesce((v_validation ->> 'ok')::boolean, false) is not true then
    raise exception 'admin_approve_property_book_card: validation_failed %', v_validation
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
    'book_card_legacy_access', coalesce(v_prop.book_card_legacy_access, false)
  );

  -- Atomic one-shot: concurrent second caller finds 0 rows → already_approved.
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
      'validation', v_validation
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
    'invite_sent', false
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

-- Expose legacy flag on get/list; needs_clarification badge stays "not yet first-approved".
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
    'approval_blockers', case
      when v_prop.book_card_approved_at is not null then '[]'::jsonb
      else coalesce(v_validation -> 'errors', '[]'::jsonb)
           || coalesce(v_validation -> 'warnings', '[]'::jsonb)
    end
  );
end;
$fn$;

revoke all on function public.admin_get_property_book(bigint) from public, anon;
grant execute on function public.admin_get_property_book(bigint) to authenticated;
grant execute on function public.admin_get_property_book(bigint) to service_role;

drop function if exists public.admin_list_property_book(integer);

create function public.admin_list_property_book(p_limit integer default 500)
returns table (
  property_id bigint,
  apartment_number text,
  floor bigint,
  section_code text,
  block_code text,
  purpose text,
  area_sqm numeric,
  ideal_parts_percent numeric,
  ownership_type text,
  owner_count integer,
  owner_phone text,
  owner_phone_secondary text,
  book_complete boolean,
  needs_clarification boolean,
  book_review_required boolean,
  book_card_approved boolean,
  book_card_approved_at timestamptz,
  book_card_version integer,
  book_card_legacy_access boolean,
  clarification jsonb,
  validation jsonb
)
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 500), 2000));
begin
  perform public.admin_assert_book_admin();
  return query
  select
    p.id,
    p.apartment_number::text,
    p.floor::bigint,
    p.section_code,
    p.block_code,
    p.purpose,
    p.area_sqm::numeric,
    p.ideal_parts_percent,
    p.ownership_type,
    (
      select count(*)::integer
      from public.property_book_active_owners(p.id)
    ),
    (
      select string_agg(v.phone, ' · ' order by v.id)
      from (
        select o.id, nullif(btrim(coalesce(o.phone, '')), '') as phone
        from public.property_book_active_owners(p.id) as o
      ) as v
      where v.phone is not null
    ),
    (
      select string_agg(v.phone_secondary, ' · ' order by v.id)
      from (
        select o.id, nullif(btrim(coalesce(o.phone_secondary, '')), '') as phone_secondary
        from public.property_book_active_owners(p.id) as o
      ) as v
      where v.phone_secondary is not null
    ),
    public.property_book_is_complete(p.id),
    -- List badge "needs clarification" / pending first-approve (not field incompleteness).
    (p.book_card_approved_at is null),
    coalesce(p.book_review_required, false),
    (p.book_card_approved_at is not null),
    p.book_card_approved_at,
    p.book_card_version,
    coalesce(p.book_card_legacy_access, false),
    public.property_book_clarification_issues(p.id),
    public.property_book_validate(p.id)
  from public.properties as p
  where p.archived_at is null
  order by
    lower(coalesce(nullif(btrim(p.block_code), ''), '')),
    lower(coalesce(nullif(btrim(p.section_code), ''), '')),
    p.floor nulls last,
    p.apartment_number asc,
    p.id asc
  limit v_limit;
end;
$fn$;

revoke all on function public.admin_list_property_book(integer) from public, anon;
grant execute on function public.admin_list_property_book(integer) to authenticated;
grant execute on function public.admin_list_property_book(integer) to service_role;

-- Transfer must not clear approval or invent re-clarify via review flag.
create or replace function public.property_book_mark_review_after_transfer()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
begin
  if tg_op = 'UPDATE'
     and new.status = 'утверждена'
     and old.status is distinct from 'утверждена'
  then
    perform public.log_property_change(
      new.property_id, 'book_ui', 'book', 'update',
      jsonb_build_object(
        'kind', 'transfer_approved_card_stays_approved',
        'transfer_id', new.id,
        'book_card_approved', public.property_book_card_is_approved(new.property_id),
        'book_card_legacy_access', (
          select coalesce(p.book_card_legacy_access, false)
          from public.properties as p
          where p.id = new.property_id
        )
      ),
      'ownership_transfer_approved_book_status_unchanged'
    );
  end if;
  return new;
end;
$fn$;

commit;
