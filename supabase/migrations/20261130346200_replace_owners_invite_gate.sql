-- New owner emails from Book replace (approve transfer) do not auto-activate cabinet access.
-- Continuing emails on the same property keep voting_eligible when complete.
-- Activation: property_book_activate_owner_after_invite on invite accept.
begin;

CREATE OR REPLACE FUNCTION public.admin_replace_property_book_owners(p_property_id bigint, p_owners jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $fn$
declare
  v_item jsonb;
  v_kind text;
  v_old_emails text[];
  v_payload_legal integer := 0;
  v_payload_natural integer := 0;
  v_before_composition text;
  v_prev jsonb;
  v_prev_owners jsonb := '[]'::jsonb;
  v_phone text;
  v_phone_secondary text;
  v_email text;
  v_existing_n integer := 0;
  v_payload_n integer := 0;
  v_owner_n integer := 0;
  v_all_identity_only boolean := true;
  v_share numeric;
  v_eligible boolean;
  v_first text;
  v_last text;
  v_ename text;
  v_ideal numeric;
begin
  perform public.admin_assert_book_admin();
  perform public.property_book_set_mutating(true);

  if not exists (select 1 from public.properties as p where p.id = p_property_id) then
    raise exception 'admin_replace_property_book_owners: not found'
      using errcode = 'P0002';
  end if;
  if p_owners is null or jsonb_typeof(p_owners) <> 'array' then
    raise exception 'admin_replace_property_book_owners: owners array required'
      using errcode = '22023';
  end if;

  select count(*)::integer into v_existing_n
  from public.property_registry_people as r
  where r.property_id = p_property_id
    and r.relation_type = 'owner'
    and r.deregistered_at is null;

  for v_item in select value from jsonb_array_elements(p_owners) as t(value)
  loop
    v_owner_n := v_owner_n + 1;
    if public.property_book_owner_row_has_payload(v_item) then
      v_payload_n := v_payload_n + 1;
      v_all_identity_only := false;
    end if;
    v_kind := nullif(btrim(coalesce(v_item ->> 'entity_kind', '')), '');
    if v_kind = 'legal_entity' then
      v_payload_legal := v_payload_legal + 1;
    elsif v_kind in ('natural_person', 'sole_trader') then
      v_payload_natural := v_payload_natural + 1;
    elsif v_kind is null then
      if nullif(btrim(coalesce(v_item ->> 'entity_name', '')), '') is not null then
        v_payload_legal := v_payload_legal + 1;
      elsif nullif(btrim(coalesce(v_item ->> 'first_name', '')), '') is not null
         or nullif(btrim(coalesce(v_item ->> 'last_name', '')), '') is not null then
        v_payload_natural := v_payload_natural + 1;
      end if;
    end if;
  end loop;

  -- Identity-only file rows must not wipe / stack stubs on apartments that already have owners.
  if v_owner_n > 0 and v_all_identity_only and v_existing_n > 0 then
    return public.admin_get_property_book(p_property_id);
  end if;

  v_before_composition := public.property_ownership_composition(p_property_id);
  -- Simplified owners import may create person+org drafts without ownership_type.
  -- Allow mixed composition; sync helpers still gate access_ready until complete.
  if v_payload_legal > 0 and v_payload_natural > 0 then
    perform set_config('app.property_book_allow_existing_mixed', 'on', true);
  elsif v_before_composition = 'mixed' then
    perform set_config('app.property_book_allow_existing_mixed', 'on', true);
  end if;

  select coalesce(array_agg(lower(btrim(r.email))), array[]::text[])
    into v_old_emails
  from public.property_registry_people as r
  where r.property_id = p_property_id
    and r.relation_type = 'owner'
    and r.deregistered_at is null
    and nullif(btrim(coalesce(r.email, '')), '') is not null;

  select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]'::jsonb)
    into v_prev_owners
  from public.property_registry_people as r
  where r.property_id = p_property_id
    and r.relation_type = 'owner'
    and r.deregistered_at is null;

  update public.property_registry_people as r
     set deregistered_at = coalesce(r.deregistered_at, current_date),
         updated_at = now()
   where r.property_id = p_property_id
     and r.relation_type = 'owner'
     and r.deregistered_at is null;

  -- Identity-only → exactly one empty draft stub.
  if v_all_identity_only then
    insert into public.property_registry_people (
      property_id, relation_type, entity_kind,
      first_name, middle_name, last_name, entity_name, eik_bulstat, email,
      phone, phone_secondary,
      ownership_share_percent, ideal_parts_percent,
      registered_at, lives_on_property, voting_eligible, admin_status
    ) values (
      p_property_id, 'owner', null,
      null, null, null, null, null, null,
      null, null,
      null, null,
      current_date, null, false, 'active'
    );
  else
    for v_item in select value from jsonb_array_elements(p_owners) as t(value)
    loop
      -- Mixed payload+identity rows: keep payload only (do not stack empty stubs).
      if not public.property_book_owner_row_has_payload(v_item) then
        continue;
      end if;

      -- Do not invent natural_person / legal_entity when the file omits the type.
      v_kind := lower(nullif(btrim(coalesce(v_item ->> 'entity_kind', '')), ''));
      if v_kind is not null and v_kind not in ('natural_person', 'legal_entity', 'sole_trader') then
        v_kind := null;
      end if;

      v_email := lower(nullif(btrim(coalesce(v_item ->> 'email', '')), ''));
      v_first := nullif(btrim(coalesce(v_item ->> 'first_name', '')), '');
      v_last := nullif(btrim(coalesce(v_item ->> 'last_name', '')), '');
      v_ename := nullif(btrim(coalesce(v_item ->> 'entity_name', '')), '');

      select x.value into v_prev
      from jsonb_array_elements(v_prev_owners) as x(value)
      where (
          v_email is not null
          and lower(btrim(coalesce(x.value ->> 'email', ''))) = v_email
        )
         or (
          v_email is null
          and (x.value ->> 'entity_kind') = v_kind
          and coalesce(nullif(btrim(coalesce(x.value ->> 'first_name', '')), ''), '')
              = coalesce(v_first, '')
          and coalesce(nullif(btrim(coalesce(x.value ->> 'last_name', '')), ''), '')
              = coalesce(v_last, '')
          and coalesce(nullif(btrim(coalesce(x.value ->> 'entity_name', '')), ''), '')
              = coalesce(v_ename, '')
        )
      order by (x.value ->> 'id')::bigint
      limit 1;
      if not found then
        v_prev := null;
      end if;

      if v_item ? 'phone' then
        v_phone := nullif(btrim(coalesce(v_item ->> 'phone', '')), '');
      elsif v_prev is not null then
        v_phone := nullif(btrim(coalesce(v_prev ->> 'phone', '')), '');
      else
        v_phone := null;
      end if;

      if v_item ? 'phone_secondary' then
        v_phone_secondary := nullif(btrim(coalesce(v_item ->> 'phone_secondary', '')), '');
      elsif v_prev is not null then
        v_phone_secondary := nullif(btrim(coalesce(v_prev ->> 'phone_secondary', '')), '');
      else
        v_phone_secondary := null;
      end if;

      begin
        v_share := nullif(btrim(coalesce(v_item ->> 'ownership_share_percent', '')), '')::numeric;
      exception when others then
        v_share := null;
      end;
      begin
        if v_item ? 'ideal_parts_percent'
           and nullif(btrim(coalesce(v_item ->> 'ideal_parts_percent', '')), '') is not null then
          v_ideal := nullif(btrim(v_item ->> 'ideal_parts_percent'), '')::numeric;
        elsif v_prev is not null then
          v_ideal := nullif(btrim(coalesce(v_prev ->> 'ideal_parts_percent', '')), '')::numeric;
        else
          v_ideal := null;
        end if;
      exception when others then
        v_ideal := null;
      end;

      -- Complete Book row is necessary but not sufficient for new emails:
      -- continuing owners (email already active on this property) keep access;
      -- newly introduced emails stay voting_eligible=false until invite accept.
      v_eligible :=
        v_kind is not null
        and v_email is not null
        and position('@' in v_email) > 0
        and v_share is not null and v_share > 0
        and (
          (v_kind = 'natural_person' and v_first is not null and v_last is not null)
          or (v_kind = 'legal_entity' and v_ename is not null
              and nullif(btrim(coalesce(v_item ->> 'eik_bulstat', '')), '') is not null)
          or (v_kind = 'sole_trader' and (
                v_ename is not null or (v_first is not null and v_last is not null)
              ))
        )
        and (v_email = any (v_old_emails));

      insert into public.property_registry_people (
        property_id, relation_type, entity_kind,
        first_name, middle_name, last_name, entity_name, eik_bulstat, email,
        phone, phone_secondary,
        ownership_share_percent, ideal_parts_percent,
        registered_at, lives_on_property, voting_eligible, admin_status
      ) values (
        p_property_id,
        'owner',
        v_kind,
        v_first,
        nullif(btrim(coalesce(v_item ->> 'middle_name', '')), ''),
        v_last,
        v_ename,
        nullif(btrim(coalesce(v_item ->> 'eik_bulstat', '')), ''),
        v_email,
        v_phone,
        v_phone_secondary,
        v_share,
        v_ideal,
        current_date,
        null,
        v_eligible,
        'active'
      );
    end loop;
  end if;

  update public.property_access_invites as i
     set status = 'expired'
   where i.property_id = p_property_id
     and i.status = 'pending'
     and not exists (
       select 1
       from public.property_registry_people as r
       where r.property_id = p_property_id
         and r.relation_type = 'owner'
         and r.deregistered_at is null
         and lower(btrim(coalesce(r.email, ''))) = lower(btrim(i.email))
     );

  perform set_config('app.property_book_allow_existing_mixed', 'off', true);
  perform public.property_book_sync_portal_owner_fields(p_property_id);

  return public.admin_get_property_book(p_property_id);
end;
$fn$;

revoke all on function public.admin_replace_property_book_owners(bigint, jsonb) from public, anon;
revoke execute on function public.admin_replace_property_book_owners(bigint, jsonb) from authenticated;
grant execute on function public.admin_replace_property_book_owners(bigint, jsonb) to service_role;

commit;