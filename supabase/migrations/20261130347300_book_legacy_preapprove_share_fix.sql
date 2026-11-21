-- Legacy pre-approve: keep composition/email/access guards, but allow correcting
-- ownership_share_percent / ideal_parts_percent on existing owners before first
-- formal approval. After book_card_approved_at is set, share/ideal stay transfer-only.

begin;
CREATE OR REPLACE FUNCTION public.admin_save_property_book_card_owners(p_property_id bigint, p_owners jsonb, p_expected_version integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $fn$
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
  v_legacy boolean;
  v_share_deltas jsonb := '[]'::jsonb;
  v_ideal_deltas jsonb := '[]'::jsonb;
begin
  perform public.admin_assert_book_admin();
  perform public.property_book_set_mutating(true);

  select p.book_card_approved_at, p.book_card_version, coalesce(p.book_card_legacy_access, false)
    into v_approved_at, v_version, v_legacy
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

  -- ---------- Pure draft (not approved, not legacy): free roster edit; never grant access ----------
  -- Legacy-access cards keep card-save guards (email/share/composition) even before first approve.
  if v_approved_at is null and v_legacy is not true then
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

  -- ---------- Approved OR legacy access: hardened guards (transfer / access-email) ----------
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
    -- Formal first approval: share/ideal only via ownership transfer.
    -- Legacy pre-approve: allow correcting source shares/ideals for existing owners.
    if v_approved_at is not null then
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
    end if;
    if v_share is null then v_share := v_old_share; end if;
    if v_ideal is null then v_ideal := v_old_ideal; end if;

    if v_approved_at is null
       and v_legacy is true
       and v_old_share is not null
       and v_share is not null
       and abs(coalesce(v_share, 0) - coalesce(v_old_share, 0)) > 0.000001 then
      v_share_deltas := v_share_deltas || jsonb_build_array(jsonb_build_object(
        'owner_id', v_id,
        'from', v_old_share,
        'to', v_share
      ));
    end if;
    if v_approved_at is null
       and v_legacy is true
       and v_old_ideal is not null
       and v_ideal is not null
       and abs(coalesce(v_ideal, 0) - coalesce(v_old_ideal, 0)) > 0.000001 then
      v_ideal_deltas := v_ideal_deltas || jsonb_build_array(jsonb_build_object(
        'owner_id', v_id,
        'from', v_old_ideal,
        'to', v_ideal
      ));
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

    -- Preserve legacy cabinet access flags; do not silently revoke on share fix.
    if v_approved_at is null and v_legacy is true then
      v_eligible := coalesce(v_row.voting_eligible, false);
    else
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
    jsonb_build_object(
      'kind', case
        when v_approved_at is null and v_legacy is true then 'card_save_owners_legacy_preapprove'
        else 'card_save_owners'
      end,
      'owner_ids', to_jsonb(v_payload_ids),
      'legacy_access', v_legacy,
      'share_deltas', v_share_deltas,
      'ideal_deltas', v_ideal_deltas
    ),
    case
      when v_approved_at is null and v_legacy is true then 'property_book_card_saved_legacy_preapprove'
      else 'property_book_card_saved'
    end
  );
  return public.admin_get_property_book(p_property_id);
exception
  when others then
    perform public.property_book_set_mutating(false);
    raise;
end;
$fn$;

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

insert into supabase_migrations.schema_migrations (version, name, statements)
select '20261130347300', 'book_legacy_preapprove_share_fix', array[]::text[]
where not exists (
  select 1 from supabase_migrations.schema_migrations where version = '20261130347300'
);

commit;
