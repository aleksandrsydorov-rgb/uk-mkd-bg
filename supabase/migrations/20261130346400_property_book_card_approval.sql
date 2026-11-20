-- =============================================================================
-- Property Book first-card approval (post setup wizard).
-- - book_card_approved_at null => not yet admin-approved source data
-- - Before approval: draft roster edits allowed; never grant cabinet access
-- - Invite gated until approved; owns_property requires approved OR legacy access
-- - Existing access-ready owners: book_card_legacy_access (no fake first-approve)
-- - Transfer no longer flips card back to "needs clarification"
-- =============================================================================

begin;

alter table public.properties
  add column if not exists book_card_approved_at timestamptz null;

alter table public.properties
  add column if not exists book_card_approved_by text null;

alter table public.properties
  add column if not exists book_card_approved_roster jsonb null;

alter table public.properties
  add column if not exists book_card_version integer not null default 0;

alter table public.properties
  add column if not exists book_card_legacy_access boolean not null default false;

comment on column public.properties.book_card_approved_at is
  'First admin approval of Book source card (once per lifetime). Null = not formally approved. Distinct from book_card_legacy_access and book_review_required.';
comment on column public.properties.book_card_approved_roster is
  'Snapshot of active owners/shares at approval time (audit version).';
comment on column public.properties.book_card_version is
  'Optimistic concurrency token; incremented on card save and approval.';
comment on column public.properties.book_card_legacy_access is
  'Cabinet access existed before first-approval scheme. Preserves access without inventing a first-approval event.';

-- Transition: preserve existing cabinet access WITHOUT inventing a first-approval
-- event (no approved_at / approved_by / history row). See also 467 repair.
update public.properties as p
   set book_card_legacy_access = true
 where coalesce(p.book_card_legacy_access, false) is not true
   and p.book_card_approved_at is null
   and exists (
     select 1
     from public.property_registry_people as r
     where r.property_id = p.id
       and r.relation_type = 'owner'
       and r.deregistered_at is null
       and public.property_book_owner_row_access_ready(r)
   );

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

-- Access readiness: Book email alone is not enough — card must be approved.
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

-- Dual-mode card owner save
create or replace function public.admin_save_property_book_card_owners(
  p_property_id bigint,
  p_owners jsonb,
  p_expected_version integer default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_item jsonb;
  v_id bigint;
  v_row public.property_registry_people%rowtype;
  v_email text;
  v_new_email text;
  v_kind text;
  v_share numeric;
  v_ideal numeric;
  v_first text;
  v_last text;
  v_ename text;
  v_eligible boolean;
  v_payload_ids bigint[] := array[]::bigint[];
  v_active_ids bigint[];
  v_missing bigint;
  v_phone text;
  v_phone_secondary text;
  v_payload_n integer := 0;
  v_old_share numeric;
  v_old_ideal numeric;
  v_approved_at timestamptz;
  v_version integer;
  v_new_id bigint;
begin
  perform public.admin_assert_book_admin();
  perform public.property_book_set_mutating(true);

  select p.book_card_approved_at, p.book_card_version
    into v_approved_at, v_version
  from public.properties as p
  where p.id = p_property_id
  for update;
  if not found then
    raise exception 'admin_save_property_book_card_owners: not found'
      using errcode = 'P0002';
  end if;
  if p_expected_version is not null and p_expected_version is distinct from v_version then
    raise exception 'admin_save_property_book_card_owners: stale_card_version'
      using errcode = 'P0001';
  end if;
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' then
    raise exception 'admin_save_property_book_card_owners: owners array required'
      using errcode = '22023';
  end if;

  -- ---------- Draft (not yet approved): free edit, never grant access ----------
  if v_approved_at is null then
    select coalesce(array_agg(r.id order by r.id), array[]::bigint[])
      into v_active_ids
    from public.property_registry_people as r
    where r.property_id = p_property_id
      and r.relation_type = 'owner'
      and r.deregistered_at is null;

    -- Deregister owners omitted from payload
    for v_missing in
      select r.id
      from public.property_registry_people as r
      where r.property_id = p_property_id
        and r.relation_type = 'owner'
        and r.deregistered_at is null
        and not exists (
          select 1
          from jsonb_array_elements(p_owners) as t(value)
          where nullif(btrim(coalesce(t.value ->> 'id', '')), '')::bigint = r.id
        )
    loop
      update public.property_registry_people as r
         set deregistered_at = coalesce(r.deregistered_at, current_date),
             voting_eligible = false,
             updated_at = now()
       where r.id = v_missing;
    end loop;

    for v_item in select value from jsonb_array_elements(p_owners) as t(value)
    loop
      v_payload_n := v_payload_n + 1;
      v_id := nullif(btrim(coalesce(v_item ->> 'id', '')), '')::bigint;
      v_kind := lower(nullif(btrim(coalesce(v_item ->> 'entity_kind', '')), ''));
      if v_kind is not null and v_kind not in ('natural_person', 'legal_entity', 'sole_trader') then
        v_kind := null;
      end if;
      v_new_email := lower(nullif(btrim(coalesce(v_item ->> 'email', '')), ''));
      v_first := nullif(btrim(coalesce(v_item ->> 'first_name', '')), '');
      v_last := nullif(btrim(coalesce(v_item ->> 'last_name', '')), '');
      v_ename := nullif(btrim(coalesce(v_item ->> 'entity_name', '')), '');
      begin
        v_share := nullif(btrim(coalesce(v_item ->> 'ownership_share_percent', '')), '')::numeric;
      exception when others then
        v_share := null;
      end;
      begin
        v_ideal := nullif(btrim(coalesce(v_item ->> 'ideal_parts_percent', '')), '')::numeric;
      exception when others then
        v_ideal := null;
      end;
      v_phone := case when v_item ? 'phone' then nullif(btrim(coalesce(v_item ->> 'phone', '')), '') else null end;
      v_phone_secondary := case
        when v_item ? 'phone_secondary' then nullif(btrim(coalesce(v_item ->> 'phone_secondary', '')), '')
        else null
      end;

      if v_id is null then
        insert into public.property_registry_people (
          property_id, relation_type, entity_kind,
          first_name, middle_name, last_name, entity_name, eik_bulstat, email,
          phone, phone_secondary,
          ownership_share_percent, ideal_parts_percent,
          registered_at, lives_on_property, voting_eligible, admin_status
        ) values (
          p_property_id, 'owner', v_kind,
          v_first,
          nullif(btrim(coalesce(v_item ->> 'middle_name', '')), ''),
          v_last, v_ename,
          nullif(btrim(coalesce(v_item ->> 'eik_bulstat', '')), ''),
          v_new_email, v_phone, v_phone_secondary,
          v_share, v_ideal,
          current_date, null, false, 'active'
        )
        returning id into v_new_id;
        v_payload_ids := array_append(v_payload_ids, v_new_id);
      else
        select r.* into v_row
        from public.property_registry_people as r
        where r.id = v_id
          and r.property_id = p_property_id
          and r.relation_type = 'owner'
          and r.deregistered_at is null;
        if not found then
          raise exception 'admin_save_property_book_card_owners: owner id % not active', v_id
            using errcode = 'P0002';
        end if;
        update public.property_registry_people as r
           set entity_kind = coalesce(v_kind, r.entity_kind),
               first_name = v_first,
               middle_name = nullif(btrim(coalesce(v_item ->> 'middle_name', '')), ''),
               last_name = v_last,
               entity_name = v_ename,
               eik_bulstat = case
                 when v_item ? 'eik_bulstat' then nullif(btrim(coalesce(v_item ->> 'eik_bulstat', '')), '')
                 else r.eik_bulstat
               end,
               email = v_new_email,
               phone = case when v_item ? 'phone' then v_phone else r.phone end,
               phone_secondary = case
                 when v_item ? 'phone_secondary' then v_phone_secondary else r.phone_secondary
               end,
               ownership_share_percent = v_share,
               ideal_parts_percent = v_ideal,
               voting_eligible = false,
               updated_at = now()
         where r.id = v_id;
        v_payload_ids := array_append(v_payload_ids, v_id);
      end if;
    end loop;

    if v_payload_n = 0 then
      raise exception 'admin_save_property_book_card_owners: owners array required'
        using errcode = '22023';
    end if;

    -- Expire any pending invites on unapproved cards (invite must not stick).
    update public.property_access_invites as i
       set status = 'expired'
     where i.property_id = p_property_id
       and i.status = 'pending';

    update public.properties as p
       set book_card_version = p.book_card_version + 1
     where p.id = p_property_id;

    perform public.property_book_sync_portal_owner_fields(p_property_id);
    perform public.property_book_set_mutating(false);
    perform public.log_property_change(
      p_property_id, 'book_ui', 'book', 'update',
      jsonb_build_object('kind', 'card_save_owners_draft', 'owner_ids', to_jsonb(v_payload_ids)),
      'property_book_card_saved_draft'
    );
    return public.admin_get_property_book(p_property_id);
  end if;

  -- ---------- Approved: hardened guards (transfer / access-email for protected fields) ----------
  select coalesce(array_agg(r.id order by r.id), array[]::bigint[])
    into v_active_ids
  from public.property_registry_people as r
  where r.property_id = p_property_id
    and r.relation_type = 'owner'
    and r.deregistered_at is null;

  for v_item in select value from jsonb_array_elements(p_owners) as t(value)
  loop
    v_payload_n := v_payload_n + 1;
    v_id := nullif(btrim(coalesce(v_item ->> 'id', '')), '')::bigint;
    if v_id is null then
      raise exception 'admin_save_property_book_card_owners: composition_add_blocked — add/replace owners only via approved ownership transfer'
        using errcode = 'P0001';
    end if;
    select r.* into v_row
    from public.property_registry_people as r
    where r.id = v_id
      and r.property_id = p_property_id
      and r.relation_type = 'owner'
      and r.deregistered_at is null;
    if not found then
      raise exception 'admin_save_property_book_card_owners: owner id % not active on property', v_id
        using errcode = 'P0002';
    end if;
    v_payload_ids := array_append(v_payload_ids, v_id);

    v_email := lower(nullif(btrim(coalesce(v_row.email, '')), ''));
    v_new_email := lower(nullif(btrim(coalesce(v_item ->> 'email', '')), ''));
    if v_email is not null and v_email is distinct from v_new_email then
      raise exception 'admin_save_property_book_card_owners: email_change_blocked — use access-email change action'
        using errcode = 'P0001';
    end if;
    if v_email is null then
      v_email := v_new_email;
    end if;

    begin
      v_share := nullif(btrim(coalesce(v_item ->> 'ownership_share_percent', '')), '')::numeric;
    exception when others then
      v_share := v_row.ownership_share_percent;
    end;
    begin
      if v_item ? 'ideal_parts_percent'
         and nullif(btrim(coalesce(v_item ->> 'ideal_parts_percent', '')), '') is not null then
        v_ideal := nullif(btrim(v_item ->> 'ideal_parts_percent'), '')::numeric;
      else
        v_ideal := v_row.ideal_parts_percent;
      end if;
    exception when others then
      v_ideal := v_row.ideal_parts_percent;
    end;

    v_old_share := v_row.ownership_share_percent;
    v_old_ideal := v_row.ideal_parts_percent;
    if v_old_share is not null
       and v_share is not null
       and abs(coalesce(v_share, 0) - coalesce(v_old_share, 0)) > 0.000001 then
      raise exception 'admin_save_property_book_card_owners: share_change_blocked — ownership share changes require approved transfer'
        using errcode = 'P0001';
    end if;
    if v_old_ideal is not null
       and v_ideal is not null
       and abs(coalesce(v_ideal, 0) - coalesce(v_old_ideal, 0)) > 0.000001 then
      raise exception 'admin_save_property_book_card_owners: ideal_change_blocked — owner ideal parts changes require approved transfer'
        using errcode = 'P0001';
    end if;
    if v_share is null then v_share := v_old_share; end if;
    if v_ideal is null then v_ideal := v_old_ideal; end if;

    v_kind := lower(nullif(btrim(coalesce(v_item ->> 'entity_kind', '')), ''));
    if v_kind is null or v_kind not in ('natural_person', 'legal_entity', 'sole_trader') then
      v_kind := v_row.entity_kind;
    end if;
    v_first := nullif(btrim(coalesce(v_item ->> 'first_name', '')), '');
    v_last := nullif(btrim(coalesce(v_item ->> 'last_name', '')), '');
    v_ename := nullif(btrim(coalesce(v_item ->> 'entity_name', '')), '');
    if v_item ? 'phone' then
      v_phone := nullif(btrim(coalesce(v_item ->> 'phone', '')), '');
    else
      v_phone := v_row.phone;
    end if;
    if v_item ? 'phone_secondary' then
      v_phone_secondary := nullif(btrim(coalesce(v_item ->> 'phone_secondary', '')), '');
    else
      v_phone_secondary := v_row.phone_secondary;
    end if;

    v_eligible := coalesce(v_row.voting_eligible, false);
    if v_email is null
       or position('@' in coalesce(v_email, '')) = 0
       or v_share is null
       or v_share <= 0
       or (v_kind = 'natural_person' and (v_first is null or v_last is null))
       or (
         v_kind = 'legal_entity'
         and (
           v_ename is null
           or nullif(btrim(coalesce(v_item ->> 'eik_bulstat', coalesce(v_row.eik_bulstat, ''))), '') is null
         )
       )
    then
      v_eligible := false;
    end if;

    update public.property_registry_people as r
       set entity_kind = v_kind,
           first_name = v_first,
           middle_name = nullif(btrim(coalesce(v_item ->> 'middle_name', '')), ''),
           last_name = v_last,
           entity_name = v_ename,
           eik_bulstat = case
             when v_item ? 'eik_bulstat' then nullif(btrim(coalesce(v_item ->> 'eik_bulstat', '')), '')
             else r.eik_bulstat
           end,
           email = v_email,
           phone = v_phone,
           phone_secondary = v_phone_secondary,
           ownership_share_percent = v_share,
           ideal_parts_percent = v_ideal,
           voting_eligible = v_eligible,
           updated_at = now()
     where r.id = v_id;
  end loop;

  if v_payload_n = 0 then
    raise exception 'admin_save_property_book_card_owners: owners array required'
      using errcode = '22023';
  end if;
  foreach v_missing in array v_active_ids
  loop
    if not (v_missing = any (v_payload_ids)) then
      raise exception 'admin_save_property_book_card_owners: owner_removal_blocked — access revoke only via approved ownership transfer'
        using errcode = 'P0001';
    end if;
  end loop;
  if cardinality(v_payload_ids) is distinct from cardinality(v_active_ids) then
    raise exception 'admin_save_property_book_card_owners: composition_change_blocked — roster size changes require approved transfer'
      using errcode = 'P0001';
  end if;

  update public.properties as p
     set book_card_version = p.book_card_version + 1
   where p.id = p_property_id;

  perform public.property_book_sync_portal_owner_fields(p_property_id);
  perform public.property_book_set_mutating(false);
  perform public.log_property_change(
    p_property_id, 'book_ui', 'book', 'update',
    jsonb_build_object('kind', 'card_save_owners', 'owner_ids', to_jsonb(v_payload_ids)),
    'property_book_card_saved'
  );
  return public.admin_get_property_book(p_property_id);
exception
  when others then
    perform public.property_book_set_mutating(false);
    raise;
end;
$fn$;

-- Keep 2-arg overload for existing clients
create or replace function public.admin_save_property_book_card_owners(
  p_property_id bigint,
  p_owners jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
begin
  return public.admin_save_property_book_card_owners(p_property_id, p_owners, null);
end;
$fn$;

revoke all on function public.admin_save_property_book_card_owners(bigint, jsonb) from public, anon;
grant execute on function public.admin_save_property_book_card_owners(bigint, jsonb) to authenticated;
grant execute on function public.admin_save_property_book_card_owners(bigint, jsonb) to service_role;
revoke all on function public.admin_save_property_book_card_owners(bigint, jsonb, integer) from public, anon;
grant execute on function public.admin_save_property_book_card_owners(bigint, jsonb, integer) to authenticated;
grant execute on function public.admin_save_property_book_card_owners(bigint, jsonb, integer) to service_role;

-- Approve card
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

  -- Atomic one-shot (concurrent second caller → already_approved). Full history
  -- payload (version + property snapshot) is finalized in 467.
  update public.properties as p
     set book_card_approved_at = now(),
         book_card_approved_by = v_actor,
         book_card_approved_roster = v_roster,
         book_card_version = p.book_card_version + 1,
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
      'approved_at', now(),
      'book_card_version', v_prop.book_card_version + 1,
      'roster', v_roster,
      'validation', v_validation
    ),
    'property_book_card_approved'
  );

  return jsonb_build_object(
    'ok', true,
    'property_id', p_property_id,
    'book_card_approved_at', now(),
    'book_card_approved_by', v_actor,
    'book_card_version', v_prop.book_card_version + 1,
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

-- Invite gate: require approved card
create or replace function public.admin_create_property_invite(
  p_property_id bigint,
  p_registry_people_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_owner public.property_registry_people%rowtype;
  v_staff integer := public.current_staff_id();
  v_token text;
  v_hash text;
  v_id uuid;
  v_expires timestamptz := now() + interval '24 hours';
  v_email text;
begin
  perform public.admin_assert_book_admin();

  if not exists (select 1 from public.properties as p where p.id = p_property_id) then
    raise exception 'admin_create_property_invite: property not found'
      using errcode = 'P0002';
  end if;
  if not public.property_book_card_is_approved(p_property_id) then
    raise exception 'admin_create_property_invite: card_not_approved — approve Book card first'
      using errcode = 'P0001';
  end if;

  select r.* into v_owner
  from public.property_registry_people as r
  where r.id = p_registry_people_id
    and r.property_id = p_property_id
    and r.relation_type = 'owner'
    and r.deregistered_at is null;
  if not found then
    raise exception 'admin_create_property_invite: not a current Book owner'
      using errcode = 'P0002';
  end if;

  v_email := lower(nullif(btrim(coalesce(v_owner.email, '')), ''));
  if v_email is null or position('@' in v_email) = 0 then
    raise exception 'admin_create_property_invite: email required'
      using errcode = '22023';
  end if;

  update public.property_access_invites as i
     set status = 'expired'
   where i.property_id = p_property_id
     and (
       i.registry_people_id = p_registry_people_id
       or lower(i.email) = v_email
     )
     and i.status = 'pending';

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  insert into public.property_access_invites (
    property_id, email, token_hash, status, expires_at, invited_by_staff_id,
    registry_people_id, delivery_channel, delivery_status
  ) values (
    p_property_id, v_email, v_hash, 'pending', v_expires, v_staff,
    p_registry_people_id, 'copy_link', 'COPY_LINK'
  )
  returning id into v_id;

  return jsonb_build_object(
    'id', v_id,
    'property_id', p_property_id,
    'registry_people_id', p_registry_people_id,
    'email', v_email,
    'expires_at', v_expires,
    'token', v_token,
    'status', 'pending',
    'delivery_channel', 'copy_link',
    'delivery_status', 'COPY_LINK',
    'email_sent', false,
    'profile_incomplete', not public.property_book_owner_row_access_ready(v_owner)
  );
end;
$fn$;

revoke all on function public.admin_create_property_invite(bigint, bigint) from public, anon;
grant execute on function public.admin_create_property_invite(bigint, bigint) to authenticated;

-- Mass invites: skip unapproved cards
create or replace function public.property_book_mark_review_after_transfer()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
begin
  -- Approved ownership transfer must NOT return the card to "needs clarification".
  -- Keep book_card_approved_at; do not set book_review_required.
  if tg_op = 'UPDATE'
     and new.status = 'утверждена'
     and old.status is distinct from 'утверждена'
  then
    perform public.log_property_change(
      new.property_id, 'transfer', 'book', 'update',
      jsonb_build_object(
        'kind', 'transfer_approved_card_stays_approved',
        'transfer_id', new.id,
        'book_card_approved', public.property_book_card_is_approved(new.property_id)
      ),
      'ownership_transfer_approved_book_status_unchanged'
    );
  end if;
  return new;
end;
$fn$;

commit;
