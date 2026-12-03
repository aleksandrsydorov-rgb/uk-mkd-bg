-- After ownership transfer: card is no longer «утверждена».
-- Admin final-approves only after active owners confirm data in the cabinet.

begin;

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
    update public.properties as p
       set book_review_required = true,
           book_card_approved_at = null,
           book_card_approved_by = null,
           book_card_approved_roster = null,
           book_card_version = coalesce(p.book_card_version, 0) + 1
     where p.id = new.property_id;

    perform public.log_property_change(
      new.property_id, 'book_ui', 'book', 'update',
      jsonb_build_object(
        'kind', 'transfer_approved_clears_card_approval',
        'transfer_id', new.id,
        'book_card_approved', false,
        'book_review_required', true
      ),
      'ownership_transfer_approved_book_review_required'
    );
  end if;
  return new;
end;
$fn$;

comment on function public.property_book_mark_review_after_transfer() is
  'On owner_transfers → утверждена: clear book_card_approved_* and set book_review_required.';

-- Catch-up: approved transfers after last formal approval leave the card unapproved.
update public.properties as p
   set book_review_required = true,
       book_card_approved_at = null,
       book_card_approved_by = null,
       book_card_approved_roster = null,
       book_card_version = coalesce(p.book_card_version, 0) + 1
 where p.book_card_approved_at is not null
   and exists (
     select 1
       from public.owner_transfers as t
      where t.property_id = p.id
        and t.status = 'утверждена'
        and coalesce(t.decided_at, t.created_at) >= p.book_card_approved_at
   );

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
  v_pending_owners integer;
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

  -- After transfer / review mark: every active owner must confirm cabinet data first.
  if coalesce(v_prop.book_review_required, false) then
    select count(*)::integer
      into v_pending_owners
    from public.property_registry_people as r
    where r.property_id = p_property_id
      and r.relation_type = 'owner'
      and r.deregistered_at is null
      and r.owner_data_confirmed_at is null;
    if coalesce(v_pending_owners, 0) > 0 then
      raise exception 'admin_approve_property_book_card: owner_confirm_required'
        using errcode = 'P0001';
    end if;
    if exists (
      select 1
        from public.property_book_clarification_requests as q
       where q.property_id = p_property_id
         and q.channel = 'owner_card_change'
         and q.status = 'open'
    ) then
      raise exception 'admin_approve_property_book_card: open_owner_card_change'
        using errcode = 'P0001';
    end if;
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
  where value is distinct from 'object_ideal_parts_required'
    and value is distinct from 'natural_name_required';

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
    'object_ideal_deferred', v_prop.ideal_parts_percent is null,
    'after_owner_confirm', coalesce(v_prop.book_review_required, false)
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
      'object_ideal_deferred', v_prop.ideal_parts_percent is null,
      'after_owner_confirm', coalesce(v_prop.book_review_required, false)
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

commit;
