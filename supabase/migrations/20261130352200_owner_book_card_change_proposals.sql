-- Owner edits Book card → structured proposal (было/стало) + book_review_required.
-- Admin applies proposed fields, then clears card review (confirm card).

begin;

alter table public.property_book_clarification_requests
  add column if not exists proposed_patch jsonb not null default '{}'::jsonb;

alter table public.property_book_clarification_requests
  add column if not exists baseline_snapshot jsonb not null default '{}'::jsonb;

alter table public.property_book_clarification_requests
  add column if not exists status text;

update public.property_book_clarification_requests
   set status = 'open'
 where status is null;

alter table public.property_book_clarification_requests
  alter column status set default 'open';

alter table public.property_book_clarification_requests
  alter column status set not null;

alter table public.property_book_clarification_requests
  drop constraint if exists property_book_clarification_requests_status_check;

alter table public.property_book_clarification_requests
  add constraint property_book_clarification_requests_status_check
  check (status in ('open', 'applied', 'rejected', 'superseded'));

alter table public.property_book_clarification_requests
  add column if not exists resolved_at timestamptz null;

alter table public.property_book_clarification_requests
  drop constraint if exists property_book_clarification_requests_channel_check;

alter table public.property_book_clarification_requests
  add constraint property_book_clarification_requests_channel_check
  check (
    channel in (
      'manual_copy',
      'email_queued',
      'internal_note',
      'owner_first_entry',
      'owner_card_change'
    )
  );

comment on column public.property_book_clarification_requests.proposed_patch is
  'Owner-proposed Book card fields as {field:{from,to}} for admin review.';
comment on column public.property_book_clarification_requests.baseline_snapshot is
  'Snapshot of values before the owner proposal (property + owner contact fields).';

create index if not exists property_book_clarification_requests_open_card_idx
  on public.property_book_clarification_requests (property_id, created_at desc)
  where channel = 'owner_card_change' and status = 'open';

create or replace function public.jsonb_object_keys_array(p jsonb)
returns text[]
language sql
immutable
as $fn$
  select coalesce(array_agg(k order by k), '{}'::text[])
  from jsonb_object_keys(coalesce(p, '{}'::jsonb)) as k;
$fn$;

revoke all on function public.jsonb_object_keys_array(jsonb) from public, anon;
grant execute on function public.jsonb_object_keys_array(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Owner: submit structured card changes (does not apply live until admin)
-- ---------------------------------------------------------------------------

create or replace function public.owner_submit_book_card_changes(
  p_property_id bigint,
  p_patch jsonb,
  p_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_owner public.property_registry_people%rowtype;
  v_prop public.properties%rowtype;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_msg text := nullif(btrim(coalesce(p_message, '')), '');
  v_diff jsonb := '{}'::jsonb;
  v_baseline jsonb := '{}'::jsonb;
  v_request_id bigint;
  v_to text;
  v_from text;
  v_num_to numeric;
  v_num_from numeric;
  v_int_to integer;
  v_int_from integer;
begin
  if auth.uid() is null or v_email is null then
    raise exception 'owner_submit_book_card_changes: not authenticated'
      using errcode = '28000';
  end if;
  if not public.owner_linked_to_property(p_property_id) then
    raise exception 'owner_submit_book_card_changes: not allowed'
      using errcode = '42501';
  end if;

  select * into v_prop from public.properties as p where p.id = p_property_id;
  if v_prop.id is null then
    raise exception 'owner_submit_book_card_changes: property not found'
      using errcode = 'P0002';
  end if;

  v_owner := public.property_book_active_owner_by_email(p_property_id, v_email);
  if v_owner.id is null then
    raise exception 'owner_submit_book_card_changes: owner row not found'
      using errcode = '42501';
  end if;

  if v_msg is not null and char_length(v_msg) > 4000 then
    raise exception 'owner_submit_book_card_changes: message too long'
      using errcode = '22023';
  end if;

  v_baseline := jsonb_build_object(
    'area_sqm', to_jsonb(v_prop.area_sqm),
    'floor', to_jsonb(v_prop.floor),
    'purpose', to_jsonb(v_prop.purpose),
    'ideal_parts_percent', to_jsonb(v_prop.ideal_parts_percent),
    'first_name', to_jsonb(v_owner.first_name),
    'middle_name', to_jsonb(v_owner.middle_name),
    'last_name', to_jsonb(v_owner.last_name),
    'phone', to_jsonb(v_owner.phone),
    'phone_secondary', to_jsonb(v_owner.phone_secondary),
    'email', to_jsonb(v_owner.email),
    'ownership_share_percent', to_jsonb(v_owner.ownership_share_percent)
  );

  -- Property fields
  if v_patch ? 'area_sqm' then
    v_from := coalesce(v_prop.area_sqm::text, '');
    if nullif(btrim(coalesce(v_patch ->> 'area_sqm', '')), '') is null then
      v_num_to := null;
    else
      begin
        v_num_to := (btrim(v_patch ->> 'area_sqm'))::numeric;
      exception when others then
        raise exception 'owner_submit_book_card_changes: invalid area_sqm'
          using errcode = '22023';
      end;
    end if;
    if v_num_to is distinct from v_prop.area_sqm then
      v_diff := v_diff || jsonb_build_object(
        'area_sqm', jsonb_build_object('from', v_prop.area_sqm, 'to', v_num_to)
      );
    end if;
  end if;

  if v_patch ? 'floor' then
    if nullif(btrim(coalesce(v_patch ->> 'floor', '')), '') is null then
      v_int_to := null;
    else
      begin
        v_int_to := (btrim(v_patch ->> 'floor'))::integer;
      exception when others then
        raise exception 'owner_submit_book_card_changes: invalid floor'
          using errcode = '22023';
      end;
    end if;
    if v_int_to is distinct from v_prop.floor then
      v_diff := v_diff || jsonb_build_object(
        'floor', jsonb_build_object('from', v_prop.floor, 'to', v_int_to)
      );
    end if;
  end if;

  if v_patch ? 'purpose' then
    v_to := nullif(btrim(coalesce(v_patch ->> 'purpose', '')), '');
    v_from := nullif(btrim(coalesce(v_prop.purpose, '')), '');
    if v_to is distinct from v_from then
      v_diff := v_diff || jsonb_build_object(
        'purpose', jsonb_build_object('from', v_prop.purpose, 'to', v_to)
      );
    end if;
  end if;

  if v_patch ? 'ideal_parts_percent' then
    if nullif(btrim(coalesce(v_patch ->> 'ideal_parts_percent', '')), '') is null then
      v_num_to := null;
    else
      begin
        v_num_to := (btrim(v_patch ->> 'ideal_parts_percent'))::numeric;
      exception when others then
        raise exception 'owner_submit_book_card_changes: invalid ideal_parts_percent'
          using errcode = '22023';
      end;
    end if;
    if v_num_to is distinct from v_prop.ideal_parts_percent then
      v_diff := v_diff || jsonb_build_object(
        'ideal_parts_percent',
        jsonb_build_object('from', v_prop.ideal_parts_percent, 'to', v_num_to)
      );
    end if;
  end if;

  -- Owner contact / share (own row only)
  if v_owner.entity_kind in ('natural_person', 'sole_trader') then
    if v_patch ? 'first_name' then
      v_to := nullif(btrim(coalesce(v_patch ->> 'first_name', '')), '');
      if v_to is distinct from nullif(btrim(coalesce(v_owner.first_name, '')), '') then
        v_diff := v_diff || jsonb_build_object(
          'first_name', jsonb_build_object('from', v_owner.first_name, 'to', v_to)
        );
      end if;
    end if;
    if v_patch ? 'middle_name' then
      v_to := nullif(btrim(coalesce(v_patch ->> 'middle_name', '')), '');
      if v_to is distinct from nullif(btrim(coalesce(v_owner.middle_name, '')), '') then
        v_diff := v_diff || jsonb_build_object(
          'middle_name', jsonb_build_object('from', v_owner.middle_name, 'to', v_to)
        );
      end if;
    end if;
    if v_patch ? 'last_name' then
      v_to := nullif(btrim(coalesce(v_patch ->> 'last_name', '')), '');
      if v_to is distinct from nullif(btrim(coalesce(v_owner.last_name, '')), '') then
        v_diff := v_diff || jsonb_build_object(
          'last_name', jsonb_build_object('from', v_owner.last_name, 'to', v_to)
        );
      end if;
    end if;
  end if;

  if v_patch ? 'phone' then
    v_to := nullif(btrim(coalesce(v_patch ->> 'phone', '')), '');
    if v_to is distinct from nullif(btrim(coalesce(v_owner.phone, '')), '') then
      v_diff := v_diff || jsonb_build_object(
        'phone', jsonb_build_object('from', v_owner.phone, 'to', v_to)
      );
    end if;
  end if;

  if v_patch ? 'phone_secondary' then
    v_to := nullif(btrim(coalesce(v_patch ->> 'phone_secondary', '')), '');
    if v_to is distinct from nullif(btrim(coalesce(v_owner.phone_secondary, '')), '') then
      v_diff := v_diff || jsonb_build_object(
        'phone_secondary', jsonb_build_object('from', v_owner.phone_secondary, 'to', v_to)
      );
    end if;
  end if;

  if v_patch ? 'email' then
    v_to := lower(nullif(btrim(coalesce(v_patch ->> 'email', '')), ''));
    if v_to is distinct from lower(nullif(btrim(coalesce(v_owner.email, '')), '')) then
      v_diff := v_diff || jsonb_build_object(
        'email', jsonb_build_object('from', v_owner.email, 'to', v_to)
      );
    end if;
  end if;

  if v_patch ? 'ownership_share_percent' then
    if nullif(btrim(coalesce(v_patch ->> 'ownership_share_percent', '')), '') is null then
      v_num_to := null;
    else
      begin
        v_num_to := (btrim(v_patch ->> 'ownership_share_percent'))::numeric;
      exception when others then
        raise exception 'owner_submit_book_card_changes: invalid ownership_share_percent'
          using errcode = '22023';
      end;
    end if;
    if v_num_to is distinct from v_owner.ownership_share_percent then
      v_diff := v_diff || jsonb_build_object(
        'ownership_share_percent',
        jsonb_build_object('from', v_owner.ownership_share_percent, 'to', v_num_to)
      );
    end if;
  end if;

  if v_diff = '{}'::jsonb then
    raise exception 'owner_submit_book_card_changes: no changes'
      using errcode = '22023';
  end if;

  -- Supersede prior open card-change proposals for this property.
  update public.property_book_clarification_requests as r
     set status = 'superseded',
         resolved_at = timezone('utc', now())
   where r.property_id = p_property_id
     and r.channel = 'owner_card_change'
     and r.status = 'open';

  insert into public.property_book_clarification_requests (
    property_id,
    registry_people_id,
    channel,
    message_text,
    missing_codes,
    proposed_patch,
    baseline_snapshot,
    status,
    created_by_email,
    created_by_uid
  ) values (
    p_property_id,
    v_owner.id,
    'owner_card_change',
    coalesce(v_msg, 'Owner proposed Book card field changes'),
    public.jsonb_object_keys_array(v_diff),
    v_diff,
    v_baseline,
    'open',
    v_email,
    auth.uid()
  )
  returning id into v_request_id;

  update public.properties as p
     set book_review_required = true
   where p.id = p_property_id;

  perform public.log_property_change(
    p_property_id,
    'book_ui',
    'owner',
    'update',
    jsonb_build_object(
      'kind', 'owner_book_card_change_proposed',
      'request_id', v_request_id,
      'diff', v_diff
    ),
    'owner proposed Book card changes; review required'
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', v_request_id,
    'property_id', p_property_id,
    'diff', v_diff,
    'book_review_required', true
  );
end;
$fn$;

revoke all on function public.owner_submit_book_card_changes(bigint, jsonb, text)
  from public, anon;
grant execute on function public.owner_submit_book_card_changes(bigint, jsonb, text)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Admin: list open card-change proposals (with diff)
-- ---------------------------------------------------------------------------

create or replace function public.admin_list_open_book_card_changes(
  p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 200));
  v_rows jsonb;
begin
  if auth.uid() is null then
    raise exception 'admin_list_open_book_card_changes: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_list_open_book_card_changes: not allowed'
      using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      r.id,
      r.property_id,
      p.apartment_number,
      p.section_code,
      r.registry_people_id,
      r.message_text,
      r.proposed_patch,
      r.baseline_snapshot,
      r.created_by_email,
      r.created_at,
      p.book_review_required
    from public.property_book_clarification_requests as r
    join public.properties as p on p.id = r.property_id
    where r.channel = 'owner_card_change'
      and r.status = 'open'
    order by r.created_at desc
    limit v_limit
  ) as x;

  return jsonb_build_object('items', coalesce(v_rows, '[]'::jsonb));
end;
$fn$;

revoke all on function public.admin_list_open_book_card_changes(integer) from public, anon;
grant execute on function public.admin_list_open_book_card_changes(integer) to authenticated;

create or replace function public.admin_get_open_book_card_change_for_property(
  p_property_id bigint
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_row jsonb;
begin
  if auth.uid() is null then
    raise exception 'admin_get_open_book_card_change_for_property: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_get_open_book_card_change_for_property: not allowed'
      using errcode = '42501';
  end if;

  select to_jsonb(x)
    into v_row
  from (
    select
      r.id,
      r.property_id,
      r.registry_people_id,
      r.message_text,
      r.proposed_patch,
      r.baseline_snapshot,
      r.created_by_email,
      r.created_at,
      r.status
    from public.property_book_clarification_requests as r
    where r.property_id = p_property_id
      and r.channel = 'owner_card_change'
      and r.status = 'open'
    order by r.created_at desc
    limit 1
  ) as x;

  return coalesce(v_row, 'null'::jsonb);
end;
$fn$;

revoke all on function public.admin_get_open_book_card_change_for_property(bigint)
  from public, anon;
grant execute on function public.admin_get_open_book_card_change_for_property(bigint)
  to authenticated;

-- ---------------------------------------------------------------------------
-- Admin: apply proposed changes (step 1). Card confirm stays clear_review (step 2).
-- ---------------------------------------------------------------------------

create or replace function public.admin_apply_owner_book_card_change(
  p_request_id bigint,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_req public.property_book_clarification_requests%rowtype;
  v_diff jsonb;
  v_key text;
  v_to jsonb;
  v_applied jsonb := '{}'::jsonb;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'admin_apply_owner_book_card_change: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_apply_owner_book_card_change: not allowed'
      using errcode = '42501';
  end if;

  select * into v_req
  from public.property_book_clarification_requests as r
  where r.id = p_request_id
  for update;

  if v_req.id is null then
    raise exception 'admin_apply_owner_book_card_change: not found'
      using errcode = 'P0002';
  end if;
  if v_req.channel is distinct from 'owner_card_change' or v_req.status is distinct from 'open' then
    raise exception 'admin_apply_owner_book_card_change: not open'
      using errcode = '22023';
  end if;

  v_diff := coalesce(v_req.proposed_patch, '{}'::jsonb);

  for v_key in select * from jsonb_object_keys(v_diff)
  loop
    v_to := v_diff -> v_key -> 'to';

    if v_key in ('area_sqm', 'floor', 'purpose', 'ideal_parts_percent') then
      if v_key = 'area_sqm' then
        update public.properties
           set area_sqm = nullif(v_to #>> '{}', '')::numeric
         where id = v_req.property_id;
      elsif v_key = 'floor' then
        update public.properties
           set floor = nullif(v_to #>> '{}', '')::integer
         where id = v_req.property_id;
      elsif v_key = 'purpose' then
        update public.properties
           set purpose = nullif(v_to #>> '{}', '')
         where id = v_req.property_id;
      elsif v_key = 'ideal_parts_percent' then
        update public.properties
           set ideal_parts_percent = nullif(v_to #>> '{}', '')::numeric
         where id = v_req.property_id;
      end if;
      v_applied := v_applied || jsonb_build_object(v_key, v_diff -> v_key);
    elsif v_key in (
      'first_name', 'middle_name', 'last_name', 'phone', 'phone_secondary',
      'email', 'ownership_share_percent'
    ) then
      if v_req.registry_people_id is null then
        raise exception 'admin_apply_owner_book_card_change: owner row missing'
          using errcode = '22023';
      end if;
      if v_key = 'first_name' then
        update public.property_registry_people
           set first_name = nullif(v_to #>> '{}', ''), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'middle_name' then
        update public.property_registry_people
           set middle_name = nullif(v_to #>> '{}', ''), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'last_name' then
        update public.property_registry_people
           set last_name = nullif(v_to #>> '{}', ''), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'phone' then
        update public.property_registry_people
           set phone = nullif(v_to #>> '{}', ''), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'phone_secondary' then
        update public.property_registry_people
           set phone_secondary = nullif(v_to #>> '{}', ''), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'email' then
        update public.property_registry_people
           set email = lower(nullif(v_to #>> '{}', '')), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'ownership_share_percent' then
        update public.property_registry_people
           set ownership_share_percent = nullif(v_to #>> '{}', '')::numeric,
               updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      end if;
      v_applied := v_applied || jsonb_build_object(v_key, v_diff -> v_key);
    end if;
  end loop;

  perform public.property_book_sync_portal_owner_fields(v_req.property_id);

  update public.property_book_clarification_requests as r
     set status = 'applied',
         resolved_at = timezone('utc', now()),
         message_text = case
           when v_note is null then r.message_text
           else r.message_text || E'\n\n[admin] ' || v_note
         end
   where r.id = v_req.id;

  perform public.log_property_change(
    v_req.property_id,
    'book_ui',
    'admin',
    'update',
    jsonb_build_object(
      'kind', 'owner_book_card_change_applied',
      'request_id', v_req.id,
      'applied', v_applied
    ),
    'admin applied owner Book card changes; card still needs confirmation if review_required'
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', v_req.id,
    'property_id', v_req.property_id,
    'applied', v_applied,
    'book_review_required', (
      select coalesce(p.book_review_required, false)
      from public.properties as p
      where p.id = v_req.property_id
    )
  );
end;
$fn$;

revoke all on function public.admin_apply_owner_book_card_change(bigint, text)
  from public, anon;
grant execute on function public.admin_apply_owner_book_card_change(bigint, text)
  to authenticated;

-- Owner can see open proposal for own property (display pending values).
create or replace function public.owner_get_open_book_card_change(
  p_property_id bigint
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_row jsonb;
begin
  if auth.uid() is null then
    raise exception 'owner_get_open_book_card_change: not authenticated'
      using errcode = '28000';
  end if;
  if not public.owner_linked_to_property(p_property_id) then
    raise exception 'owner_get_open_book_card_change: not allowed'
      using errcode = '42501';
  end if;

  select to_jsonb(x)
    into v_row
  from (
    select
      r.id,
      r.property_id,
      r.proposed_patch,
      r.baseline_snapshot,
      r.message_text,
      r.created_at,
      r.status
    from public.property_book_clarification_requests as r
    where r.property_id = p_property_id
      and r.channel = 'owner_card_change'
      and r.status = 'open'
    order by r.created_at desc
    limit 1
  ) as x;

  return coalesce(v_row, 'null'::jsonb);
end;
$fn$;

revoke all on function public.owner_get_open_book_card_change(bigint) from public, anon;
grant execute on function public.owner_get_open_book_card_change(bigint) to authenticated;

-- Allow admin updates on clarification rows (status resolve).
grant select, insert, update on table public.property_book_clarification_requests to authenticated;

commit;
