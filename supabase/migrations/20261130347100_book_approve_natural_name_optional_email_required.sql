-- First card approval: natural-person FIO (first/middle/last) is optional.
-- Email remains required for approval (presence + format). Legal entity /
-- sole-trader name gates and share/type rules are unchanged.
-- Access/invite readiness still requires FIO separately (not relaxed here).

begin;

create or replace function public.property_book_validate_owners_payload(
  p_purpose text,
  p_area_sqm numeric,
  p_ideal_parts_percent numeric,
  p_ownership_type text,
  p_owners jsonb
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_hard text[] := array[]::text[];
  v_soft text[] := array[]::text[];
  v_own jsonb;
  v_share_sum numeric := 0;
  v_natural_n integer := 0;
  v_legal_n integer := 0;
  v_owner_n integer := 0;
  v_payload_n integer := 0;
  v_kind text;
  v_share numeric;
  v_documented numeric;
  v_computed numeric;
  v_own_type text := lower(btrim(coalesce(p_ownership_type, '')));
  v_prop_ideal numeric := p_ideal_parts_percent;
  v_has_any_share boolean := false;
  v_email text;
begin
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' then
    return jsonb_build_object(
      'ok', false,
      'importable', true,
      'errors', '[]'::jsonb,
      'warnings', jsonb_build_array('owners_required'),
      'owner_count', 0,
      'creatable_owner_count', 0,
      'share_sum', 0,
      'ideal_sum', 0
    );
  end if;

  if nullif(btrim(coalesce(p_purpose, '')), '') is null then
    v_soft := array_append(v_soft, 'purpose_required');
  end if;
  if p_area_sqm is null or p_area_sqm <= 0 then
    v_soft := array_append(v_soft, 'area_required');
  end if;
  if v_prop_ideal is null then
    v_soft := array_append(v_soft, 'object_ideal_parts_required');
  end if;
  if v_own_type is null or v_own_type not in ('sole', 'shared') then
    v_soft := array_append(v_soft, 'ownership_type_required');
  end if;

  for v_own in select value from jsonb_array_elements(p_owners) as t(value)
  loop
    v_owner_n := v_owner_n + 1;
    if public.property_book_owner_row_has_payload(v_own) then
      v_payload_n := v_payload_n + 1;
    end if;

    begin
      v_share := nullif(btrim(coalesce(v_own ->> 'ownership_share_percent', '')), '')::numeric;
    exception when others then
      v_hard := array_append(v_hard, 'owner_share_invalid');
      v_share := null;
    end;
    if v_share is null or v_share <= 0 then
      v_soft := array_append(v_soft, 'owner_share_required');
    else
      v_has_any_share := true;
      v_share_sum := v_share_sum + v_share;
    end if;

    begin
      v_documented := nullif(btrim(coalesce(v_own ->> 'ideal_parts_percent', '')), '')::numeric;
    exception when others then
      v_hard := array_append(v_hard, 'owner_ideal_parts_invalid');
      v_documented := null;
    end;
    v_computed := public.property_book_owner_vote_weight(v_prop_ideal, v_share);
    if v_documented is not null and v_computed is not null
       and abs(v_documented - v_computed) > 0.01 then
      v_soft := array_append(v_soft, 'owner_vote_weight_mismatch');
    end if;

    v_email := lower(nullif(btrim(coalesce(v_own ->> 'email', '')), ''));
    if v_email is null then
      v_soft := array_append(v_soft, 'owner_email_required');
    elsif length(v_email) > 254
       or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
      v_soft := array_append(v_soft, 'owner_email_invalid');
    end if;

    v_kind := lower(btrim(coalesce(v_own ->> 'entity_kind', '')));
    if v_kind = 'legal_entity' then
      v_legal_n := v_legal_n + 1;
      if nullif(btrim(coalesce(v_own ->> 'entity_name', '')), '') is null then
        v_soft := array_append(v_soft, 'legal_name_required');
      end if;
      if nullif(btrim(coalesce(v_own ->> 'eik_bulstat', '')), '') is null then
        v_soft := array_append(v_soft, 'eik_required');
      end if;
    elsif v_kind in ('natural_person', 'sole_trader') then
      v_natural_n := v_natural_n + 1;
      -- natural_person FIO is optional for first card approval / soft clarify.
      if v_kind = 'sole_trader'
         and nullif(btrim(coalesce(v_own ->> 'entity_name', '')), '') is null
         and (
           nullif(btrim(coalesce(v_own ->> 'first_name', '')), '') is null
           or nullif(btrim(coalesce(v_own ->> 'last_name', '')), '') is null
         ) then
        v_soft := array_append(v_soft, 'sole_trader_name_required');
      end if;
    elsif v_kind = '' then
      v_soft := array_append(v_soft, 'entity_kind_required');
      -- Infer side for mixed check when names hint a person/org.
      if nullif(btrim(coalesce(v_own ->> 'entity_name', '')), '') is not null
         or nullif(btrim(coalesce(v_own ->> 'eik_bulstat', '')), '') is not null then
        v_legal_n := v_legal_n + 1;
      elsif nullif(btrim(coalesce(v_own ->> 'first_name', '')), '') is not null
         or nullif(btrim(coalesce(v_own ->> 'last_name', '')), '') is not null then
        v_natural_n := v_natural_n + 1;
      end if;
    else
      v_hard := array_append(v_hard, 'invalid_entity_kind');
    end if;
  end loop;

  if v_owner_n = 0 then
    v_soft := array_append(v_soft, 'owners_required');
  elsif v_payload_n = 0 then
    -- Identity-only stubs: one clarify message, not "cannot create".
    v_soft := array_append(v_soft, 'owners_required');
  end if;

  if v_owner_n > 0 and v_payload_n > 0 then
    if v_legal_n > 0 and v_natural_n > 0 then
      v_hard := array_append(v_hard, 'mixed_natural_legal_forbidden');
    end if;

    if v_own_type = 'sole' then
      if v_owner_n <> 1 then
        v_hard := array_append(v_hard, 'sole_requires_one_owner');
      elsif v_has_any_share and abs(v_share_sum - 100) > 0.01 then
        v_hard := array_append(v_hard, 'sole_share_must_be_100');
      end if;
      if v_legal_n = 1 and v_has_any_share and abs(v_share_sum - 100) > 0.01 then
        v_hard := array_append(v_hard, 'legal_must_own_100');
      end if;
    elsif v_own_type = 'shared' then
      if v_owner_n < 2 then
        v_hard := array_append(v_hard, 'shared_requires_two_owners');
      end if;
      if v_has_any_share and abs(v_share_sum - 100) > 0.01 then
        v_hard := array_append(v_hard, 'shares_must_sum_100');
      end if;
    end if;
  end if;

  select coalesce(array_agg(distinct e), array[]::text[]) into v_hard from unnest(v_hard) as e;
  select coalesce(array_agg(distinct e), array[]::text[]) into v_soft from unnest(v_soft) as e;

  return jsonb_build_object(
    'ok', coalesce(array_length(v_hard, 1), 0) = 0 and coalesce(array_length(v_soft, 1), 0) = 0,
    'importable', coalesce(array_length(v_hard, 1), 0) = 0,
    'errors', to_jsonb(v_hard),
    'warnings', to_jsonb(v_soft),
    'owner_count', v_owner_n,
    'creatable_owner_count', v_payload_n,
    'share_sum', v_share_sum,
    'ideal_sum', 0
  );
end;
$fn$;

-- Approve: keep object_ideal soft; also ignore legacy natural_name_required
-- if any caller still emits it. Email missing/invalid still blocks.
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

commit;
