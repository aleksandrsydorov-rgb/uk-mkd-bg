-- Property Book: card save must not revoke access; post-transfer review mark;
-- invite remains a separate admin action (approve does not create invites).
-- Does not change owns_property timing (access still follows Book email + access_ready).

begin;

-- ---------------------------------------------------------------------------
-- 1) Separate post-transfer review flag (default false → existing 115 unchanged)
-- ---------------------------------------------------------------------------
alter table public.properties
  add column if not exists book_review_required boolean not null default false;

comment on column public.properties.book_review_required is
  'Set on approved ownership transfer. Cleared only via admin_clear_property_book_review_required. Not transfer status and not legal ownership status.';

-- ---------------------------------------------------------------------------
-- 2) Clarification issues: surface post-transfer review as its own issue code
-- ---------------------------------------------------------------------------
create or replace function public.property_book_clarification_issues(p_property_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_prop public.properties%rowtype;
  v_owners jsonb := '[]'::jsonb;
  v_validation jsonb;
  v_issues jsonb := '[]'::jsonb;
  v_code text;
  v_own jsonb;
  v_idx integer := 0;
begin
  select p.* into v_prop
  from public.properties as p
  where p.id = p_property_id;
  if not found then
    return jsonb_build_object(
      'needs_clarification', false,
      'importable', false,
      'book_review_required', false,
      'issues', jsonb_build_array(jsonb_build_object(
        'scope', 'property', 'code', 'property_not_found', 'field', 'property_id'
      ))
    );
  end if;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]'::jsonb)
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

  for v_code in
    select jsonb_array_elements_text(coalesce(v_validation -> 'warnings', '[]'::jsonb))
  loop
    v_issues := v_issues || jsonb_build_array(jsonb_build_object(
      'scope', case
        when v_code like 'owner_%' or v_code in (
          'natural_name_required', 'legal_name_required', 'eik_required',
          'sole_trader_name_required', 'entity_kind_required', 'owners_required',
          'ownership_identity_incomplete'
        ) then 'owner'
        else 'property'
      end,
      'code', v_code,
      'field', case v_code
        when 'purpose_required' then 'purpose'
        when 'area_required' then 'area_sqm'
        when 'object_ideal_parts_required' then 'ideal_parts_percent'
        when 'ownership_type_required' then 'ownership_type'
        when 'owner_email_required' then 'email'
        when 'owner_share_required' then 'ownership_share_percent'
        when 'owner_ideal_parts_required' then 'ideal_parts_percent'
        when 'natural_name_required' then 'first_name'
        when 'legal_name_required' then 'entity_name'
        when 'eik_required' then 'eik_bulstat'
        when 'owners_required' then 'owners'
        else v_code
      end
    ));
  end loop;

  for v_own in select value from jsonb_array_elements(v_owners) as t(value)
  loop
    v_idx := v_idx + 1;
    if nullif(btrim(coalesce(v_own ->> 'email', '')), '') is null then
      v_issues := v_issues || jsonb_build_array(jsonb_build_object(
        'scope', 'owner',
        'code', 'owner_email_required',
        'field', 'email',
        'registry_people_id', (v_own ->> 'id')::bigint,
        'owner_index', v_idx,
        'label', coalesce(
          nullif(btrim(concat_ws(' ', v_own ->> 'first_name', v_own ->> 'last_name')), ''),
          nullif(btrim(coalesce(v_own ->> 'entity_name', '')), ''),
          format('owner#%s', v_idx)
        )
      ));
    end if;
  end loop;

  if coalesce(v_prop.book_review_required, false) then
    v_issues := jsonb_build_array(jsonb_build_object(
      'scope', 'property',
      'code', 'post_transfer_review',
      'field', 'book_review_required'
    )) || v_issues;
  end if;

  -- Deduplicate by code+registry_people_id+field
  select coalesce(jsonb_agg(distinct_issue order by distinct_issue ->> 'code'), '[]'::jsonb)
    into v_issues
  from (
    select distinct on (
      coalesce(i ->> 'code', ''),
      coalesce(i ->> 'registry_people_id', ''),
      coalesce(i ->> 'field', '')
    ) i as distinct_issue
    from jsonb_array_elements(v_issues) as e(i)
    order by
      coalesce(i ->> 'code', ''),
      coalesce(i ->> 'registry_people_id', ''),
      coalesce(i ->> 'field', '')
  ) d;

  return jsonb_build_object(
    'needs_clarification',
      jsonb_array_length(v_issues) > 0
      or coalesce(v_prop.book_review_required, false),
    'importable', coalesce((v_validation ->> 'importable')::boolean, false),
    'book_complete', coalesce((v_validation ->> 'ok')::boolean, false),
    'book_review_required', coalesce(v_prop.book_review_required, false),
    'hard_errors', coalesce(v_validation -> 'errors', '[]'::jsonb),
    'issues', v_issues
  );
end;
$fn$;

revoke all on function public.property_book_clarification_issues(bigint) from public, anon;
grant execute on function public.property_book_clarification_issues(bigint) to authenticated;
grant execute on function public.property_book_clarification_issues(bigint) to service_role;

-- ---------------------------------------------------------------------------
-- 3) Card-save owners: update in place; never deregister; never change email
-- ---------------------------------------------------------------------------
create or replace function public.admin_save_property_book_card_owners(
  p_property_id bigint,
  p_owners jsonb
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
begin
  perform public.admin_assert_book_admin();
  perform public.property_book_set_mutating(true);

  if not exists (select 1 from public.properties as p where p.id = p_property_id) then
    raise exception 'admin_save_property_book_card_owners: not found'
      using errcode = 'P0002';
  end if;
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' then
    raise exception 'admin_save_property_book_card_owners: owners array required'
      using errcode = '22023';
  end if;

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
      -- New owner rows are allowed (composition add). Access may follow owns_property
      -- if the new email is access_ready — same model as today; invite stays separate.
      v_kind := lower(nullif(btrim(coalesce(v_item ->> 'entity_kind', '')), ''));
      if v_kind is null or v_kind not in ('natural_person', 'legal_entity', 'sole_trader') then
        if nullif(btrim(coalesce(v_item ->> 'entity_name', '')), '') is not null then
          v_kind := 'legal_entity';
        else
          v_kind := 'natural_person';
        end if;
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
      v_phone := nullif(btrim(coalesce(v_item ->> 'phone', '')), '');
      v_phone_secondary := nullif(btrim(coalesce(v_item ->> 'phone_secondary', '')), '');
      v_eligible :=
        v_new_email is not null
        and position('@' in v_new_email) > 0
        and v_share is not null and v_share > 0
        and (
          (v_kind = 'natural_person' and v_first is not null and v_last is not null)
          or (v_kind = 'legal_entity' and v_ename is not null
              and nullif(btrim(coalesce(v_item ->> 'eik_bulstat', '')), '') is not null)
          or (v_kind = 'sole_trader' and (
                v_ename is not null or (v_first is not null and v_last is not null)
              ))
        );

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
        current_date, null, v_eligible, 'active'
      )
      returning id into v_id;
      v_payload_ids := array_append(v_payload_ids, v_id);
      continue;
    end if;

    select r.* into v_row
    from public.property_registry_people as r
    where r.id = v_id
      and r.property_id = p_property_id
      and r.relation_type = 'owner'
      and r.deregistered_at is null;
    if not found then
      raise exception 'admin_save_property_book_card_owners: owner id % not active on property',
        v_id
        using errcode = 'P0002';
    end if;

    v_payload_ids := array_append(v_payload_ids, v_id);

    v_email := lower(nullif(btrim(coalesce(v_row.email, '')), ''));
    v_new_email := lower(nullif(btrim(coalesce(v_item ->> 'email', '')), ''));
    -- Contact email IS the access binding today (owns_property). Refuse rebinding/clearing.
    -- First-time set on a stub (null → value) is allowed; changing an existing email is not.
    if v_email is not null and v_email is distinct from v_new_email then
      raise exception 'admin_save_property_book_card_owners: email_change_blocked — contact email binds cabinet access; use approved ownership transfer or split contact vs access binding'
        using errcode = 'P0001';
    end if;
    if v_email is null then
      v_email := v_new_email;
    end if;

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

    v_eligible :=
      v_email is not null
      and position('@' in coalesce(v_email, '')) > 0
      and v_share is not null and v_share > 0
      and (
        (v_kind = 'natural_person' and v_first is not null and v_last is not null)
        or (v_kind = 'legal_entity' and v_ename is not null
            and nullif(btrim(coalesce(v_item ->> 'eik_bulstat', coalesce(v_row.eik_bulstat, ''))), '') is not null)
        or (v_kind = 'sole_trader' and (
              v_ename is not null or (v_first is not null and v_last is not null)
            ))
      );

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

  -- Refuse silent owner removal / access revoke via card save.
  foreach v_missing in array v_active_ids
  loop
    if not (v_missing = any (v_payload_ids)) then
      raise exception 'admin_save_property_book_card_owners: owner_removal_blocked — access revoke only via approved ownership transfer'
        using errcode = 'P0001';
    end if;
  end loop;

  perform public.property_book_sync_portal_owner_fields(p_property_id);
  perform public.property_book_set_mutating(false);

  perform public.log_property_change(
    p_property_id,
    'book_ui',
    'book',
    'update',
    jsonb_build_object(
      'kind', 'card_save_owners',
      'owner_ids', to_jsonb(v_payload_ids)
    ),
    'property_book_card_saved'
  );

  return public.admin_get_property_book(p_property_id);
exception
  when others then
    perform public.property_book_set_mutating(false);
    raise;
end;
$fn$;

revoke all on function public.admin_save_property_book_card_owners(bigint, jsonb) from public, anon;
grant execute on function public.admin_save_property_book_card_owners(bigint, jsonb) to authenticated;
grant execute on function public.admin_save_property_book_card_owners(bigint, jsonb) to service_role;

-- Card UI must not call full replace (deregister+insert). Import / approve stay SECURITY DEFINER.
revoke execute on function public.admin_replace_property_book_owners(bigint, jsonb) from authenticated;

-- ---------------------------------------------------------------------------
-- 4) On approved transfer: set review flag (technical object fields untouched)
-- ---------------------------------------------------------------------------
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
       set book_review_required = true
     where p.id = new.property_id;
  end if;
  return new;
end;
$fn$;

drop trigger if exists property_book_mark_review_after_transfer_trg on public.owner_transfers;
create trigger property_book_mark_review_after_transfer_trg
  after update of status on public.owner_transfers
  for each row
  execute function public.property_book_mark_review_after_transfer();

-- ---------------------------------------------------------------------------
-- 5) Explicit clear of post-transfer review (not on open / not on ordinary save)
-- ---------------------------------------------------------------------------
create or replace function public.admin_clear_property_book_review_required(
  p_property_id bigint,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_before boolean;
begin
  perform public.admin_assert_book_admin();

  select p.book_review_required into v_before
  from public.properties as p
  where p.id = p_property_id
  for update;
  if not found then
    raise exception 'admin_clear_property_book_review_required: not found'
      using errcode = 'P0002';
  end if;

  update public.properties as p
     set book_review_required = false
   where p.id = p_property_id;

  perform public.log_property_change(
    p_property_id,
    'book_ui',
    'book',
    'update',
    jsonb_build_object(
      'kind', 'clear_review_required',
      'before', v_before,
      'after', false,
      'note', nullif(btrim(coalesce(p_note, '')), ''),
      'cleared_by', v_email
    ),
    'property_book_review_cleared'
  );

  return jsonb_build_object(
    'ok', true,
    'property_id', p_property_id,
    'book_review_required', false
  );
end;
$fn$;

revoke all on function public.admin_clear_property_book_review_required(bigint, text) from public, anon;
grant execute on function public.admin_clear_property_book_review_required(bigint, text) to authenticated;
grant execute on function public.admin_clear_property_book_review_required(bigint, text) to service_role;

-- ---------------------------------------------------------------------------
-- 6) List RPC: expose book_review_required (additive column)
-- ---------------------------------------------------------------------------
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
    coalesce((public.property_book_clarification_issues(p.id) ->> 'needs_clarification')::boolean, false),
    coalesce(p.book_review_required, false),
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

commit;
