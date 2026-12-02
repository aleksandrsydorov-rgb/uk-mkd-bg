-- First apartment entry: owner must confirm Book data (or send change requests) before cabinet.
-- Consent (portal terms) remains a separate gate after confirmation.

begin;

alter table public.property_registry_people
  add column if not exists owner_data_confirmed_at timestamptz null;

comment on column public.property_registry_people.owner_data_confirmed_at is
  'Owner attested Book data on first entry (confirm correct or after submitting change requests). Null = cabinet blocked.';

-- Allow owner-originated first-entry change notes for admin review.
alter table public.property_book_clarification_requests
  drop constraint if exists property_book_clarification_requests_channel_check;

alter table public.property_book_clarification_requests
  add constraint property_book_clarification_requests_channel_check
  check (channel in ('manual_copy', 'email_queued', 'internal_note', 'owner_first_entry'));

create or replace function public.owner_confirm_own_book_data(
  p_property_id bigint,
  p_change_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_owner public.property_registry_people%rowtype;
  v_note text := nullif(btrim(coalesce(p_change_note, '')), '');
begin
  if auth.uid() is null or v_email is null then
    raise exception 'owner_confirm_own_book_data: not authenticated' using errcode = '28000';
  end if;
  if not public.owner_linked_to_property(p_property_id) then
    raise exception 'owner_confirm_own_book_data: not allowed' using errcode = '42501';
  end if;

  v_owner := public.property_book_active_owner_by_email(p_property_id, v_email);
  if v_owner.id is null then
    raise exception 'owner_confirm_own_book_data: owner row not found' using errcode = '42501';
  end if;

  if not public.property_book_owner_row_access_ready(v_owner) then
    raise exception 'owner_confirm_own_book_data: profile incomplete' using errcode = '22023';
  end if;

  if v_note is not null then
    if char_length(v_note) > 4000 then
      raise exception 'owner_confirm_own_book_data: note too long' using errcode = '22023';
    end if;
    insert into public.property_book_clarification_requests (
      property_id,
      registry_people_id,
      channel,
      message_text,
      missing_codes,
      created_by_email,
      created_by_uid
    ) values (
      p_property_id,
      v_owner.id,
      'owner_first_entry',
      v_note,
      array[]::text[],
      v_email,
      auth.uid()
    );
    perform public.log_property_change(
      p_property_id,
      'book_ui',
      'owner',
      'update',
      jsonb_build_object(
        'kind', 'owner_first_entry_change_request',
        'registry_people_id', v_owner.id,
        'note', left(v_note, 500)
      ),
      'owner first-entry data change request'
    );
  else
    perform public.log_property_change(
      p_property_id,
      'book_ui',
      'owner',
      'update',
      jsonb_build_object(
        'kind', 'owner_first_entry_data_confirmed',
        'registry_people_id', v_owner.id
      ),
      'owner first-entry data confirmed'
    );
  end if;

  update public.property_registry_people as o
     set owner_data_confirmed_at = timezone('utc', now()),
         updated_at = timezone('utc', now())
   where o.id = v_owner.id
     and o.owner_data_confirmed_at is null;

  return jsonb_build_object(
    'ok', true,
    'property_id', p_property_id,
    'registry_people_id', v_owner.id,
    'confirmed_at', (
      select o.owner_data_confirmed_at
        from public.property_registry_people as o
       where o.id = v_owner.id
    ),
    'change_requested', v_note is not null
  );
end;
$fn$;

revoke all on function public.owner_confirm_own_book_data(bigint, text) from public, anon;
grant execute on function public.owner_confirm_own_book_data(bigint, text) to authenticated;

-- Pending UK contact edits: write admin-visible clarification instead of owns_property-gated request.
create or replace function public.owner_update_own_registry_contact(
  p_property_id bigint,
  p_patch jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_owner public.property_registry_people%rowtype;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
  v_new_email text;
  v_new_first text;
  v_new_middle text;
  v_new_last text;
  v_new_phone text;
  v_new_phone2 text;
  v_changes jsonb := '{}'::jsonb;
  v_pending text[] := array[]::text[];
  v_eligible boolean;
  k text;
begin
  if auth.uid() is null or v_email is null then
    raise exception 'owner_update_own_registry_contact: not authenticated'
      using errcode = '28000';
  end if;
  if not public.owner_linked_to_property(p_property_id) then
    raise exception 'owner_update_own_registry_contact: not allowed'
      using errcode = '42501';
  end if;

  foreach k in array array[
    'ownership_share_percent', 'ideal_parts_percent', 'entity_kind',
    'relation_type', 'eik_bulstat', 'entity_name', 'property_id', 'id',
    'apartment_number', 'section_code', 'block_code', 'voting_eligible'
  ]
  loop
    if v_patch ? k then
      raise exception 'owner_update_own_registry_contact: field not allowed: %', k
        using errcode = '42501';
    end if;
  end loop;

  v_owner := public.property_book_active_owner_by_email(p_property_id, v_email);
  if v_owner.id is null then
    raise exception 'owner_update_own_registry_contact: owner row not found'
      using errcode = '42501';
  end if;

  v_new_email := nullif(btrim(coalesce(v_patch ->> 'email', '')), '');
  v_new_first := nullif(btrim(coalesce(v_patch ->> 'first_name', '')), '');
  v_new_middle := nullif(btrim(coalesce(v_patch ->> 'middle_name', '')), '');
  v_new_last := nullif(btrim(coalesce(v_patch ->> 'last_name', '')), '');
  v_new_phone := nullif(btrim(coalesce(v_patch ->> 'phone', '')), '');
  v_new_phone2 := nullif(btrim(coalesce(v_patch ->> 'phone_secondary', '')), '');

  if v_patch ? 'email' then
    if nullif(btrim(coalesce(v_owner.email, '')), '') is null and v_new_email is not null then
      v_changes := v_changes || jsonb_build_object('email', jsonb_build_object('from', v_owner.email, 'to', lower(v_new_email)));
      update public.property_registry_people
        set email = lower(v_new_email), updated_at = now()
      where id = v_owner.id;
    elsif nullif(btrim(coalesce(v_owner.email, '')), '') is not null
          and v_new_email is not null
          and lower(v_new_email) is distinct from lower(btrim(v_owner.email)) then
      v_pending := array_append(v_pending, 'email');
    end if;
  end if;

  if v_owner.entity_kind in ('natural_person', 'sole_trader') then
    if v_patch ? 'first_name' then
      if nullif(btrim(coalesce(v_owner.first_name, '')), '') is null and v_new_first is not null then
        v_changes := v_changes || jsonb_build_object('first_name', jsonb_build_object('from', v_owner.first_name, 'to', v_new_first));
        update public.property_registry_people set first_name = v_new_first, updated_at = now() where id = v_owner.id;
      elsif nullif(btrim(coalesce(v_owner.first_name, '')), '') is not null
            and v_new_first is not null
            and v_new_first is distinct from btrim(v_owner.first_name) then
        v_pending := array_append(v_pending, 'first_name');
      end if;
    end if;
    if v_patch ? 'middle_name' then
      if nullif(btrim(coalesce(v_owner.middle_name, '')), '') is null and v_new_middle is not null then
        v_changes := v_changes || jsonb_build_object('middle_name', jsonb_build_object('from', v_owner.middle_name, 'to', v_new_middle));
        update public.property_registry_people set middle_name = v_new_middle, updated_at = now() where id = v_owner.id;
      elsif nullif(btrim(coalesce(v_owner.middle_name, '')), '') is not null
            and v_new_middle is not null
            and v_new_middle is distinct from btrim(v_owner.middle_name) then
        v_pending := array_append(v_pending, 'middle_name');
      end if;
    end if;
    if v_patch ? 'last_name' then
      if nullif(btrim(coalesce(v_owner.last_name, '')), '') is null and v_new_last is not null then
        v_changes := v_changes || jsonb_build_object('last_name', jsonb_build_object('from', v_owner.last_name, 'to', v_new_last));
        update public.property_registry_people set last_name = v_new_last, updated_at = now() where id = v_owner.id;
      elsif nullif(btrim(coalesce(v_owner.last_name, '')), '') is not null
            and v_new_last is not null
            and v_new_last is distinct from btrim(v_owner.last_name) then
        v_pending := array_append(v_pending, 'last_name');
      end if;
    end if;
  end if;

  if v_patch ? 'phone' then
    if nullif(btrim(coalesce(v_owner.phone, '')), '') is null and v_new_phone is not null then
      v_changes := v_changes || jsonb_build_object('phone', jsonb_build_object('from', v_owner.phone, 'to', v_new_phone));
      update public.property_registry_people set phone = v_new_phone, updated_at = now() where id = v_owner.id;
    elsif nullif(btrim(coalesce(v_owner.phone, '')), '') is not null
          and v_new_phone is not null
          and v_new_phone is distinct from btrim(v_owner.phone) then
      v_pending := array_append(v_pending, 'phone');
    end if;
  end if;
  if v_patch ? 'phone_secondary' then
    if nullif(btrim(coalesce(v_owner.phone_secondary, '')), '') is null and v_new_phone2 is not null then
      v_changes := v_changes || jsonb_build_object('phone_secondary', jsonb_build_object('from', v_owner.phone_secondary, 'to', v_new_phone2));
      update public.property_registry_people set phone_secondary = v_new_phone2, updated_at = now() where id = v_owner.id;
    elsif nullif(btrim(coalesce(v_owner.phone_secondary, '')), '') is not null
          and v_new_phone2 is not null
          and v_new_phone2 is distinct from btrim(v_owner.phone_secondary) then
      v_pending := array_append(v_pending, 'phone_secondary');
    end if;
  end if;

  if v_changes <> '{}'::jsonb then
    perform public.log_property_change(
      p_property_id,
      'book_ui',
      'owner',
      'update',
      v_changes,
      'owner contact clarification'
    );
    perform public.property_book_sync_portal_owner_fields(p_property_id);
  end if;

  v_eligible := public.property_book_owner_row_recompute_voting_eligible(v_owner.id);

  if coalesce(array_length(v_pending, 1), 0) > 0 then
    insert into public.property_book_clarification_requests (
      property_id,
      registry_people_id,
      channel,
      message_text,
      missing_codes,
      created_by_email,
      created_by_uid
    ) values (
      p_property_id,
      v_owner.id,
      'owner_first_entry',
      format(
        'Owner requests UK confirmation for contact fields: %s. Proposed patch: %s',
        array_to_string(v_pending, ', '),
        left(v_patch::text, 1800)
      ),
      v_pending,
      v_email,
      auth.uid()
    );
  end if;

  -- Filling empty contact fields during first entry also counts as confirmation once access-ready.
  if public.property_book_owner_row_access_ready(
       (select r from public.property_registry_people r where r.id = v_owner.id)
     )
     and (
       select o.owner_data_confirmed_at is null
         from public.property_registry_people o
        where o.id = v_owner.id
     )
  then
    update public.property_registry_people
       set owner_data_confirmed_at = timezone('utc', now()),
           updated_at = timezone('utc', now())
     where id = v_owner.id
       and owner_data_confirmed_at is null;
  end if;

  return jsonb_build_object(
    'ok', true,
    'applied', v_changes,
    'pending_uk', to_jsonb(coalesce(v_pending, array[]::text[])),
    'voting_eligible', v_eligible,
    'access_ready', public.property_book_owner_row_access_ready(
      (select r from public.property_registry_people r where r.id = v_owner.id)
    ),
    'data_confirmed', (
      select o.owner_data_confirmed_at is not null
        from public.property_registry_people o
       where o.id = v_owner.id
    ),
    'clarification', public.owner_property_book_clarification_status(p_property_id)
  );
end;
$fn$;

create or replace function public.owner_first_login_status(p_locale text default 'bg')
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_locale text := case when p_locale in ('bg', 'ru', 'en') then p_locale else 'bg' end;
  v_acceptance jsonb;
  v_rows jsonb := '[]'::jsonb;
  v_must_profile boolean := false;
  v_must_confirm boolean := false;
  v_has_link boolean := false;
  r record;
begin
  if auth.uid() is null or v_email is null then
    raise exception 'owner_first_login_status: not authenticated'
      using errcode = '28000';
  end if;

  for r in
    select p.id as property_id,
           p.apartment_number::text as apartment_number,
           p.section_code,
           p.block_code,
           p.ownership_type,
           p.ideal_parts_percent,
           o.id as registry_people_id,
           o.entity_kind,
           o.first_name,
           o.middle_name,
           o.last_name,
           o.email,
           o.phone,
           o.phone_secondary,
           o.ownership_share_percent,
           o.voting_eligible,
           o.owner_data_confirmed_at,
           public.property_book_owner_row_access_ready(o) as access_ready,
           exists (
             select 1 from public.property_access_invites i
             where i.property_id = p.id
               and i.registry_people_id = o.id
               and i.status = 'accepted'
               and lower(btrim(coalesce(i.email, ''))) = v_email
           ) as invite_accepted
    from public.property_registry_people o
    join public.properties p on p.id = o.property_id
    where o.relation_type = 'owner'
      and o.deregistered_at is null
      and lower(btrim(coalesce(o.email, ''))) = v_email
    order by p.apartment_number, p.id
  loop
    v_has_link := true;
    if not r.access_ready and r.invite_accepted then
      v_must_profile := true;
    end if;
    -- Ready Book row still requires explicit first-entry confirmation before cabinet.
    if r.access_ready and r.owner_data_confirmed_at is null then
      v_must_confirm := true;
    end if;
    if r.access_ready or r.invite_accepted then
      v_rows := v_rows || jsonb_build_array(jsonb_build_object(
        'property_id', r.property_id,
        'apartment_number', r.apartment_number,
        'section_code', r.section_code,
        'block_code', r.block_code,
        'ownership_type', r.ownership_type,
        'ideal_parts_percent', r.ideal_parts_percent,
        'registry_people_id', r.registry_people_id,
        'entity_kind', r.entity_kind,
        'first_name', r.first_name,
        'middle_name', r.middle_name,
        'last_name', r.last_name,
        'email', r.email,
        'phone', r.phone,
        'phone_secondary', r.phone_secondary,
        'ownership_share_percent', r.ownership_share_percent,
        'voting_eligible', r.voting_eligible,
        'access_ready', r.access_ready,
        'invite_accepted', r.invite_accepted,
        'data_confirmed', r.owner_data_confirmed_at is not null,
        'data_confirmed_at', r.owner_data_confirmed_at,
        'clarification', case
          when r.access_ready then null
          else public.owner_property_book_clarification_status(r.property_id)
        end
      ));
    end if;
  end loop;

  begin
    v_acceptance := public.portal_legal_acceptance_status(v_locale);
  exception when others then
    v_acceptance := jsonb_build_object('must_accept', false, 'role', 'unknown');
  end;

  if v_has_link and coalesce(v_acceptance ->> 'role', 'unknown') = 'unknown' then
    v_acceptance := coalesce(v_acceptance, '{}'::jsonb) || jsonb_build_object('role', 'owner');
  end if;

  return jsonb_build_object(
    'email', v_email,
    'must_complete_profile', v_must_profile,
    'must_confirm_book_data', v_must_confirm,
    'must_accept_terms', coalesce((v_acceptance ->> 'must_accept')::boolean, false)
      and coalesce(v_acceptance ->> 'role', '') = 'owner',
    'cabinet_ready', v_has_link
      and not v_must_profile
      and not v_must_confirm
      and not coalesce((v_acceptance ->> 'must_accept')::boolean, false),
    'acceptance', v_acceptance,
    'properties', v_rows
  );
end;
$fn$;

-- Admin queue: first-entry confirmations / change requests awaiting UK review.
create or replace function public.admin_list_owner_first_entry_reviews(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 500));
  v_pending_confirm jsonb;
  v_change_requests jsonb;
begin
  if not public.has_staff_role(
    convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8')
  ) then
    raise exception 'admin_list_owner_first_entry_reviews: not allowed' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.property_id, x.registry_people_id), '[]'::jsonb)
    into v_pending_confirm
  from (
    select
      p.id as property_id,
      p.apartment_number::text as apartment_number,
      p.section_code,
      o.id as registry_people_id,
      o.email,
      o.first_name,
      o.last_name,
      o.entity_name,
      o.owner_data_confirmed_at,
      public.property_book_owner_row_access_ready(o) as access_ready
    from public.property_registry_people o
    join public.properties p on p.id = o.property_id
    where o.relation_type = 'owner'
      and o.deregistered_at is null
      and o.owner_data_confirmed_at is null
      and public.property_book_owner_row_access_ready(o)
    order by p.apartment_number, o.id
    limit v_limit
  ) x;

  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.created_at desc), '[]'::jsonb)
    into v_change_requests
  from (
    select
      r.id,
      r.property_id,
      p.apartment_number::text as apartment_number,
      p.section_code,
      r.registry_people_id,
      r.message_text,
      r.missing_codes,
      r.created_by_email,
      r.created_at
    from public.property_book_clarification_requests r
    join public.properties p on p.id = r.property_id
    where r.channel = 'owner_first_entry'
    order by r.created_at desc
    limit v_limit
  ) x;

  return jsonb_build_object(
    'pending_confirm', coalesce(v_pending_confirm, '[]'::jsonb),
    'change_requests', coalesce(v_change_requests, '[]'::jsonb)
  );
end;
$fn$;

revoke all on function public.admin_list_owner_first_entry_reviews(integer) from public, anon;
grant execute on function public.admin_list_owner_first_entry_reviews(integer) to authenticated;

-- Do not lock existing cabinets: stamp confirmation for already access-ready owners.
update public.property_registry_people as o
   set owner_data_confirmed_at = coalesce(o.updated_at, timezone('utc', now()))
 where o.relation_type = 'owner'
   and o.deregistered_at is null
   and o.owner_data_confirmed_at is null
   and public.property_book_owner_row_access_ready(o);

-- Allow confirm RPC before portal terms (same gate as first-login profile RPCs).
create or replace function public.portal_legal_pre_request()
returns void
language plpgsql
security definer
set search_path to public
as $fn$
declare
  path text := coalesce(current_setting('request.path', true), '');
  jwt_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    ''
  );
  actor record;
  obligation uuid;
begin
  if jwt_role in ('', 'anon', 'service_role') then
    return;
  end if;

  if path like '%public_portal_legal%'
    or path like '%portal_legal_acceptance_status%'
    or path like '%portal_legal_record_acknowledgements%'
    or path like '%portal_legal_my_history%'
    or path like '%portal_legal_my_snapshot%'
    or path like '%accept_property_invite%'
    or path like '%owner_first_login_status%'
    or path like '%owner_update_own_registry_contact%'
    or path like '%owner_confirm_own_book_data%'
    or path like '%owner_property_book_clarification_status%'
    or path like '%owner_linked_to_property%'
  then
    return;
  end if;

  select * into actor from public.portal_legal_actor();
  if actor.user_id is null or actor.member_role is distinct from 'owner' then
    return;
  end if;

  obligation := public.portal_legal_terms_obligation();
  if obligation is null then
    return;
  end if;
  if exists (
    select 1 from public.portal_legal_acknowledgements a
    where a.user_id = actor.user_id
      and a.complex_id = actor.complex_id
      and a.action = 'accept_terms'
      and a.revision_id = obligation
  ) then
    return;
  end if;

  raise exception 'portal_legal_acceptance_required' using errcode = '42501';
end;
$fn$;

revoke all on function public.portal_legal_pre_request() from public;
grant execute on function public.portal_legal_pre_request() to anon, authenticated, service_role;
do $g$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    grant execute on function public.portal_legal_pre_request() to authenticator;
  end if;
end;
$g$;

commit;
