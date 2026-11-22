-- Align User Activation invite readiness with admin_create_property_invite:
-- formal Book card approval OR confirmed access-email transfer.
-- Do NOT treat book_card_legacy_access alone as invite-ready.

drop function if exists public.user_activation_link_base();

create or replace function public.user_activation_link_base()
returns table (
  registry_people_id bigint,
  property_id bigint,
  apartment_number text,
  section_code text,
  block_code text,
  floor integer,
  email text,
  display_name text,
  name_missing boolean,
  card_approved boolean,
  invite_card_ok boolean,
  invite_transfer_ok boolean,
  access_active boolean,
  access_revoked boolean,
  has_pending_invite boolean,
  has_accepted_invite boolean,
  is_registered boolean,
  link_state text
)
language sql
stable
security definer
set search_path to ''
as $fn$
  with links as (
    select
      r.id as registry_people_id,
      r.property_id,
      nullif(btrim(coalesce(p.apartment_number::text, '')), '') as apartment_number,
      nullif(btrim(coalesce(p.section_code, '')), '') as section_code,
      nullif(btrim(coalesce(p.block_code, '')), '') as block_code,
      p.floor,
      public.user_activation_normalize_email(r.email) as email,
      case
        when r.entity_kind in ('legal_entity', 'sole_trader')
          then nullif(btrim(coalesce(r.entity_name, '')), '')
        else nullif(btrim(concat_ws(' ', r.last_name, r.first_name, r.middle_name)), '')
      end as display_name,
      -- Display badge: formal approve OR legacy access designation.
      (p.book_card_approved_at is not null
        or coalesce(p.book_card_legacy_access, false)) as card_approved,
      -- Invite gate (same as admin_create_property_invite):
      public.property_book_card_is_approved(p.id) as invite_card_ok,
      exists (
        select 1
        from public.property_owner_access_email_changes as c
        where c.registry_people_id = r.id
          and c.property_id = r.property_id
          and c.status = 'confirmed'
          and c.access_switched_at is not null
      ) as invite_transfer_ok,
      public.property_book_owner_row_access_ready(r) as access_active,
      (r.cabinet_access_revoked_at is not null) as access_revoked,
      exists (
        select 1 from public.property_access_invites as i
        where i.property_id = r.property_id
          and i.status = 'pending'
          and (
            i.registry_people_id = r.id
            or lower(btrim(i.email)) = public.user_activation_normalize_email(r.email)
          )
      ) as has_pending_invite,
      exists (
        select 1 from public.property_access_invites as i
        where i.property_id = r.property_id
          and i.status = 'accepted'
          and (
            i.registry_people_id = r.id
            or lower(btrim(i.email)) = public.user_activation_normalize_email(r.email)
          )
      ) as has_accepted_invite,
      exists (
        select 1 from auth.users as u
        where public.user_activation_normalize_email(u.email)
          = public.user_activation_normalize_email(r.email)
      ) as is_registered
    from public.property_registry_people as r
    join public.properties as p on p.id = r.property_id
    where r.relation_type = 'owner'
      and r.deregistered_at is null
      and public.user_activation_normalize_email(r.email) is not null
  )
  select
    l.registry_people_id,
    l.property_id,
    l.apartment_number,
    l.section_code,
    l.block_code,
    l.floor,
    l.email,
    l.display_name,
    (l.display_name is null) as name_missing,
    l.card_approved,
    l.invite_card_ok,
    l.invite_transfer_ok,
    l.access_active,
    l.access_revoked,
    l.has_pending_invite,
    l.has_accepted_invite,
    l.is_registered,
    case
      when l.access_active then 'ACCESS_ACTIVE'
      when l.access_revoked then 'ACCESS_REVOKED'
      when l.has_pending_invite then 'INVITE_SENT'
      else 'NOT_INVITED'
    end as link_state
  from links as l;
$fn$;

revoke all on function public.user_activation_link_base() from public, anon;

create or replace function public.admin_user_activation_links(
  p_mode text default 'activation',
  p_status text default 'all',
  p_search text default null,
  p_section text default null,
  p_block text default null,
  p_floor integer default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_mode text := lower(btrim(coalesce(p_mode, 'activation')));
  v_status text := lower(btrim(coalesce(p_status, 'all')));
  v_search text := nullif(lower(btrim(coalesce(p_search, ''))), '');
  v_section text := nullif(lower(btrim(coalesce(p_section, ''))), '');
  v_block text := nullif(lower(btrim(coalesce(p_block, ''))), '');
begin
  perform public.user_activation_assert_admin();
  if v_mode not in ('activation', 'deactivation') then
    raise exception 'admin_user_activation_links: invalid mode' using errcode = '22023';
  end if;

  return coalesce(
    (
      select jsonb_agg(to_jsonb(x))
      from (
        select
          l.registry_people_id,
          l.property_id,
          l.apartment_number,
          l.section_code,
          l.block_code,
          l.floor,
          l.email,
          coalesce(l.display_name, '') as display_name,
          l.name_missing,
          l.card_approved,
          l.invite_card_ok,
          l.invite_transfer_ok,
          l.access_active,
          l.access_revoked,
          l.has_pending_invite,
          l.is_registered,
          l.link_state
        from public.user_activation_link_base() as l
        where (
            v_mode = 'activation'
            or (v_mode = 'deactivation' and l.access_active)
          )
          and (
            v_status = 'all'
            or (v_status = 'not_invited' and l.link_state in ('NOT_INVITED', 'ACCESS_REVOKED'))
            or (v_status = 'invite_sent' and l.link_state = 'INVITE_SENT')
            or (v_status = 'access_active' and l.link_state = 'ACCESS_ACTIVE')
            or (v_status = 'access_revoked' and l.link_state = 'ACCESS_REVOKED')
          )
          and (
            v_search is null
            or strpos(lower(coalesce(l.display_name, '')), v_search) > 0
            or strpos(lower(coalesce(l.email, '')), v_search) > 0
            or strpos(lower(coalesce(l.apartment_number, '')), v_search) > 0
            or strpos(l.property_id::text, v_search) > 0
          )
          and (v_section is null or lower(coalesce(l.section_code, '')) = v_section)
          and (v_block is null or lower(coalesce(l.block_code, '')) = v_block)
          and (p_floor is null or l.floor = p_floor)
        order by
          coalesce(l.apartment_number, l.property_id::text),
          l.property_id,
          l.email
      ) as x
    ),
    '[]'::jsonb
  );
end;
$fn$;

revoke all on function public.admin_user_activation_links(text, text, text, text, text, integer)
  from public, anon;
grant execute on function public.admin_user_activation_links(text, text, text, text, text, integer)
  to authenticated;

-- Keep overview link payload in sync with invite gate fields.
create or replace function public.admin_user_activation_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_now timestamptz := now();
  v_inactive interval := (public.user_activation_inactive_days() || ' days')::interval;
  v_online interval := (public.user_activation_online_minutes() || ' minutes')::interval;
  v_stale interval := (public.user_activation_invite_stale_days() || ' days')::interval;
  v_properties_total int;
  v_owners jsonb;
  v_registered jsonb;
  v_active_30 jsonb;
  v_activation_apts jsonb;
  v_links jsonb;
  v_links_not_invited jsonb;
  v_links_invite_sent jsonb;
  v_links_access_active jsonb;
  v_n int;
  v_m int;
begin
  perform public.user_activation_assert_admin();

  select count(*)::int into v_properties_total from public.properties;
  v_m := coalesce(v_properties_total, 0);

  with owners as (
    select * from public.user_activation_owner_base()
  ),
  invites as (
    select
      public.user_activation_normalize_email(i.email) as email,
      max(i.created_at) as last_invite_at,
      bool_or(i.status = 'pending' and i.expires_at > v_now) as has_pending_invite,
      bool_or(true) as has_invite
    from public.property_access_invites as i
    where public.user_activation_normalize_email(i.email) is not null
    group by 1
  ),
  auth_safe as (
    select
      public.user_activation_normalize_email(u.email) as email,
      u.id as auth_user_id,
      u.created_at as registered_at,
      u.email_confirmed_at
    from auth.users as u
    where public.user_activation_normalize_email(u.email) is not null
  ),
  reminders as (
    select
      public.user_activation_normalize_email(r.owner_email) as email,
      max(r.created_at) as last_reminder_at
    from public.user_activation_reminders as r
    group by 1
  ),
  enriched as (
    select
      o.email,
      o.display_name,
      o.properties,
      coalesce(inv.has_invite, false) as has_invite,
      inv.last_invite_at,
      coalesce(inv.has_pending_invite, false) as has_pending_invite,
      (a.auth_user_id is not null) as is_registered,
      a.registered_at,
      a.email_confirmed_at,
      pr.first_login_at,
      pr.last_login_at,
      pr.last_activity_at,
      coalesce(pr.login_count, 0) as login_count,
      rem.last_reminder_at,
      public.user_activation_derive_state(
        coalesce(inv.has_invite, false),
        a.auth_user_id is not null,
        pr.first_login_at,
        pr.last_activity_at,
        coalesce(pr.login_count, 0),
        v_now
      ) as activation_state,
      case
        when pr.last_activity_at is not null and pr.last_activity_at >= v_now - v_online
          then true
        else false
      end as recently_active,
      case
        when coalesce(inv.has_invite, false)
             and a.auth_user_id is null
             and inv.last_invite_at is not null
             and inv.last_invite_at < v_now - v_stale then true
        when a.auth_user_id is not null and pr.first_login_at is null then true
        when pr.first_login_at is not null
             and (pr.last_activity_at is null or pr.last_activity_at < v_now - v_inactive) then true
        else false
      end as needs_attention,
      case
        when a.auth_user_id is not null
          and pr.last_activity_at is not null
          and pr.last_activity_at >= v_now - v_inactive
          then true
        else false
      end as active_last_30_days
    from owners as o
    left join invites as inv on inv.email = o.email
    left join auth_safe as a on a.email = o.email
    left join public.user_activation_profiles as pr on pr.email = o.email
    left join reminders as rem on rem.email = o.email
  ),
  owner_json as (
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'email', e.email,
        'display_name', e.display_name,
        'properties', e.properties,
        'has_invite', e.has_invite,
        'has_pending_invite', e.has_pending_invite,
        'last_invite_at', e.last_invite_at,
        'is_registered', e.is_registered,
        'registered_at', e.registered_at,
        'email_confirmed_at', e.email_confirmed_at,
        'first_login_at', e.first_login_at,
        'last_login_at', e.last_login_at,
        'last_activity_at', e.last_activity_at,
        'login_count', e.login_count,
        'activation_state', e.activation_state,
        'recently_active', e.recently_active,
        'needs_attention', e.needs_attention,
        'last_reminder_at', e.last_reminder_at,
        'active_last_30_days', e.active_last_30_days
      )
      order by e.display_name, e.email
    ), '[]'::jsonb) as rows
    from enriched as e
  ),
  link_rows as (
    select
      l.registry_people_id,
      l.property_id,
      l.apartment_number,
      l.section_code,
      l.block_code,
      l.floor,
      l.email,
      l.display_name,
      l.name_missing,
      l.card_approved,
      l.invite_card_ok,
      l.invite_transfer_ok,
      l.access_active,
      l.access_revoked,
      l.has_pending_invite,
      l.is_registered,
      l.link_state
    from public.user_activation_link_base() as l
  ),
  link_json as (
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'registry_people_id', r.registry_people_id,
        'property_id', r.property_id,
        'apartment_number', r.apartment_number,
        'section_code', r.section_code,
        'block_code', r.block_code,
        'floor', r.floor,
        'email', r.email,
        'display_name', coalesce(r.display_name, ''),
        'name_missing', r.name_missing,
        'card_approved', r.card_approved,
        'invite_card_ok', r.invite_card_ok,
        'invite_transfer_ok', r.invite_transfer_ok,
        'access_active', r.access_active,
        'access_revoked', r.access_revoked,
        'has_pending_invite', r.has_pending_invite,
        'is_registered', r.is_registered,
        'link_state', r.link_state
      )
      order by r.property_id, r.email
    ), '[]'::jsonb) as rows
    from link_rows as r
  ),
  activation_apts as (
    select
      r.property_id,
      max(r.apartment_number) as apartment_number,
      max(r.section_code) as section_code,
      max(r.block_code) as block_code,
      max(r.floor) as floor,
      jsonb_agg(
        jsonb_build_object(
          'email', r.email,
          'display_name', coalesce(r.display_name, ''),
          'registry_people_id', r.registry_people_id
        )
        order by r.email
      ) as access_holders
    from link_rows as r
    where r.access_active
    group by r.property_id
  ),
  activation_json as (
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'property_id', a.property_id,
        'apartment_number', a.apartment_number,
        'section_code', a.section_code,
        'block_code', a.block_code,
        'floor', a.floor,
        'access_holders', a.access_holders
      )
      order by a.property_id
    ), '[]'::jsonb) as rows
    from activation_apts as a
  )
  select
    (select rows from owner_json),
    (select coalesce(jsonb_agg(x), '[]'::jsonb)
       from jsonb_array_elements((select rows from owner_json)) as x
       where (x->>'is_registered')::boolean),
    (select coalesce(jsonb_agg(x), '[]'::jsonb)
       from jsonb_array_elements((select rows from owner_json)) as x
       where (x->>'active_last_30_days')::boolean),
    (select rows from activation_json),
    (select rows from link_json),
    (select coalesce(jsonb_agg(x), '[]'::jsonb)
       from jsonb_array_elements((select rows from link_json)) as x
       where x->>'link_state' in ('NOT_INVITED', 'ACCESS_REVOKED')),
    (select coalesce(jsonb_agg(x), '[]'::jsonb)
       from jsonb_array_elements((select rows from link_json)) as x
       where x->>'link_state' = 'INVITE_SENT'),
    (select coalesce(jsonb_agg(x), '[]'::jsonb)
       from jsonb_array_elements((select rows from link_json)) as x
       where x->>'link_state' = 'ACCESS_ACTIVE')
  into
    v_owners,
    v_registered,
    v_active_30,
    v_activation_apts,
    v_links,
    v_links_not_invited,
    v_links_invite_sent,
    v_links_access_active;

  v_n := coalesce(jsonb_array_length(v_activation_apts), 0);

  return jsonb_build_object(
    'metrics', jsonb_build_object(
      'total_owners', coalesce(jsonb_array_length(v_owners), 0),
      'invited', 0,
      'registered', coalesce(jsonb_array_length(v_registered), 0),
      'first_login_completed', 0,
      'active_last_30_days', coalesce(jsonb_array_length(v_active_30), 0),
      'never_logged_in', 0,
      'dormant', 0,
      'activation_percent', case
        when v_m = 0 then 0
        else round((v_n::numeric * 100) / v_m, 2)
      end,
      'properties_total', v_m,
      'properties_with_active_owner', v_n,
      'inactive_days', public.user_activation_inactive_days(),
      'online_minutes', public.user_activation_online_minutes(),
      'links_total', coalesce(jsonb_array_length(v_links), 0),
      'links_not_invited', coalesce(jsonb_array_length(v_links_not_invited), 0),
      'links_invite_sent', coalesce(jsonb_array_length(v_links_invite_sent), 0),
      'links_access_active', coalesce(jsonb_array_length(v_links_access_active), 0)
    ),
    'drilldowns', jsonb_build_object(
      'owners', coalesce(v_owners, '[]'::jsonb),
      'registered', coalesce(v_registered, '[]'::jsonb),
      'active_30', coalesce(v_active_30, '[]'::jsonb),
      'activation_apartments', coalesce(v_activation_apts, '[]'::jsonb),
      'links_total', coalesce(v_links, '[]'::jsonb),
      'links_not_invited', coalesce(v_links_not_invited, '[]'::jsonb),
      'links_invite_sent', coalesce(v_links_invite_sent, '[]'::jsonb),
      'links_access_active', coalesce(v_links_access_active, '[]'::jsonb)
    )
  );
end;
$fn$;

revoke all on function public.admin_user_activation_overview() from public, anon;
grant execute on function public.admin_user_activation_overview() to authenticated;
