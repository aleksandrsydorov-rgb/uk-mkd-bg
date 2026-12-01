-- Persist rental/standby period start (occupant_from) and enforce date coherence
-- inside owner_update_own_occupancy. Departure without arrival (or earlier than
-- arrival) is rejected server-side. No broad GRANT UPDATE on properties.

alter table public.properties
  add column if not exists occupant_from date;

comment on column public.properties.occupant_from is
  'Residence period start (check-in). Required when occupant_until is set for rented mode.';

create or replace function public.owner_update_own_occupancy(
  p_property_id bigint,
  p_patch jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to public
as $fn$
declare
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_key text;
  v_status text;
  v_kind text;
  v_from date;
  v_until date;
  v_row public.properties%rowtype;
  v_allowed text[] := array[
    'occupancy_status',
    'occupant_kind',
    'occupant_name',
    'occupant_phone',
    'occupant_email',
    'occupant_from',
    'occupant_until',
    'pet_info'
  ];
begin
  if auth.uid() is null then
    raise exception 'owner_update_own_occupancy: not authenticated'
      using errcode = '28000';
  end if;

  if p_property_id is null then
    raise exception 'owner_update_own_occupancy: property required'
      using errcode = '22023';
  end if;

  if jsonb_typeof(v_patch) is distinct from 'object' then
    raise exception 'owner_update_own_occupancy: patch must be object'
      using errcode = '22023';
  end if;

  if not public.owns_property(p_property_id) then
    raise exception 'owner_update_own_occupancy: not allowed'
      using errcode = '42501';
  end if;

  for v_key in select jsonb_object_keys(v_patch)
  loop
    if not (v_key = any (v_allowed)) then
      raise exception 'owner_update_own_occupancy: field not allowed: %', v_key
        using errcode = '22023';
    end if;
  end loop;

  if v_patch ? 'occupancy_status' then
    v_status := nullif(lower(btrim(coalesce(v_patch->>'occupancy_status', ''))), '');
    if v_status is null or v_status not in ('owner', 'standby', 'rented') then
      raise exception 'owner_update_own_occupancy: invalid occupancy_status'
        using errcode = '22023';
    end if;
    v_patch := jsonb_set(v_patch, '{occupancy_status}', to_jsonb(v_status));
  end if;

  if v_patch ? 'occupant_kind' then
    v_kind := nullif(lower(btrim(coalesce(v_patch->>'occupant_kind', ''))), '');
    if v_kind is null or v_kind not in ('owner', 'tenant', 'user') then
      raise exception 'owner_update_own_occupancy: invalid occupant_kind'
        using errcode = '22023';
    end if;
    v_patch := jsonb_set(v_patch, '{occupant_kind}', to_jsonb(v_kind));
  end if;

  if v_patch ? 'occupant_from' then
    if v_patch->>'occupant_from' is not null
       and btrim(v_patch->>'occupant_from') <> ''
       and (v_patch->>'occupant_from') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'owner_update_own_occupancy: invalid occupant_from'
        using errcode = '22023';
    end if;
  end if;

  if v_patch ? 'occupant_until' then
    if v_patch->>'occupant_until' is not null
       and btrim(v_patch->>'occupant_until') <> ''
       and (v_patch->>'occupant_until') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'owner_update_own_occupancy: invalid occupant_until'
        using errcode = '22023';
    end if;
  end if;

  if v_patch = '{}'::jsonb then
    raise exception 'owner_update_own_occupancy: empty patch'
      using errcode = '22023';
  end if;

  select * into v_row from public.properties where id = p_property_id;
  if v_row.id is null then
    raise exception 'owner_update_own_occupancy: property not found'
      using errcode = 'P0002';
  end if;

  v_status := case
    when v_patch ? 'occupancy_status' then v_patch->>'occupancy_status'
    else v_row.occupancy_status
  end;
  v_from := case
    when v_patch ? 'occupant_from' then
      case
        when v_patch->>'occupant_from' is null
          or btrim(coalesce(v_patch->>'occupant_from', '')) = '' then null
        else (v_patch->>'occupant_from')::date
      end
    else v_row.occupant_from
  end;
  v_until := case
    when v_patch ? 'occupant_until' then
      case
        when v_patch->>'occupant_until' is null
          or btrim(coalesce(v_patch->>'occupant_until', '')) = '' then null
        else (v_patch->>'occupant_until')::date
      end
    else v_row.occupant_until
  end;

  -- Departure without arrival, or departure before arrival — reject.
  if v_until is not null and v_from is null then
    raise exception 'owner_update_own_occupancy: occupant_from required when occupant_until is set'
      using errcode = '22023';
  end if;
  if v_from is not null and v_until is not null and v_until < v_from then
    raise exception 'owner_update_own_occupancy: occupant_until before occupant_from'
      using errcode = '22023';
  end if;

  -- Rented still requires an end date (open-ended uses standby / until unknown).
  if v_status = 'rented' and v_until is null then
    raise exception 'owner_update_own_occupancy: rented requires occupant_until'
      using errcode = '22023';
  end if;
  if v_status = 'rented' and v_from is null then
    raise exception 'owner_update_own_occupancy: rented requires occupant_from'
      using errcode = '22023';
  end if;

  update public.properties as p
     set
       occupancy_status = case
         when v_patch ? 'occupancy_status' then v_patch->>'occupancy_status'
         else p.occupancy_status
       end,
       occupant_kind = case
         when v_patch ? 'occupant_kind' then v_patch->>'occupant_kind'
         else p.occupant_kind
       end,
       occupant_name = case
         when v_patch ? 'occupant_name' then nullif(btrim(v_patch->>'occupant_name'), '')
         else p.occupant_name
       end,
       occupant_phone = case
         when v_patch ? 'occupant_phone' then nullif(btrim(v_patch->>'occupant_phone'), '')
         else p.occupant_phone
       end,
       occupant_email = case
         when v_patch ? 'occupant_email' then nullif(lower(btrim(v_patch->>'occupant_email')), '')
         else p.occupant_email
       end,
       occupant_from = case
         when v_patch ? 'occupant_from' then v_from
         else p.occupant_from
       end,
       occupant_until = case
         when v_patch ? 'occupant_until' then v_until
         else p.occupant_until
       end,
       pet_info = case
         when v_patch ? 'pet_info' then nullif(btrim(v_patch->>'pet_info'), '')
         else p.pet_info
       end
   where p.id = p_property_id
  returning * into v_row;

  if v_row.id is null then
    raise exception 'owner_update_own_occupancy: property not found'
      using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'ok', true,
    'property_id', v_row.id,
    'occupancy_status', v_row.occupancy_status,
    'occupant_kind', v_row.occupant_kind,
    'occupant_name', v_row.occupant_name,
    'occupant_phone', v_row.occupant_phone,
    'occupant_email', v_row.occupant_email,
    'occupant_from', v_row.occupant_from,
    'occupant_until', v_row.occupant_until,
    'pet_info', v_row.pet_info
  );
end;
$fn$;

revoke all on function public.owner_update_own_occupancy(bigint, jsonb) from public, anon;
grant execute on function public.owner_update_own_occupancy(bigint, jsonb) to authenticated;

comment on function public.owner_update_own_occupancy(bigint, jsonb) is
  'Owner cabinet: patch residence/occupancy fields for an owned apartment only; enforces occupant_from/until coherence.';
