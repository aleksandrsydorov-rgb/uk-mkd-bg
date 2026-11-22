-- User Activation overview:
-- 1) Activation % = unique apartments with ≥1 active access link / properties registry
--    (do NOT require auth registration — issued cabinet access counts).
-- 2) Overview bundle: metrics + drilldown row sets from the same filters.

create or replace function public.admin_user_activation_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_now timestamptz := now();
  v_inactive interval := (public.user_activation_inactive_days() || ' days')::interval;
  v_total int;
  v_invited int;
  v_registered int;
  v_first_login int;
  v_active_30 int;
  v_never_login int;
  v_dormant int;
  v_properties_total int;
  v_properties_with_active_access int;
  v_links_total int;
  v_links_not_invited int;
  v_links_invite_sent int;
  v_links_access_active int;
begin
  perform public.user_activation_assert_admin();

  with owners as (
    select * from public.user_activation_owner_base()
  ),
  invites as (
    select distinct public.user_activation_normalize_email(i.email) as email
    from public.property_access_invites as i
  ),
  auth_safe as (
    select public.user_activation_normalize_email(u.email) as email
    from auth.users as u
  ),
  enriched as (
    select
      o.email,
      (inv.email is not null) as has_invite,
      (a.email is not null) as is_registered,
      pr.first_login_at,
      pr.last_activity_at,
      public.user_activation_derive_state(
        inv.email is not null,
        a.email is not null,
        pr.first_login_at,
        pr.last_activity_at,
        coalesce(pr.login_count, 0),
        v_now
      ) as activation_state
    from owners as o
    left join invites as inv on inv.email = o.email
    left join auth_safe as a on a.email = o.email
    left join public.user_activation_profiles as pr on pr.email = o.email
  )
  select
    count(*)::int,
    count(*) filter (where e.has_invite or e.is_registered)::int,
    count(*) filter (where e.is_registered)::int,
    count(*) filter (where e.first_login_at is not null)::int,
    count(*) filter (
      where e.is_registered
        and e.last_activity_at is not null
        and e.last_activity_at >= v_now - v_inactive
    )::int,
    count(*) filter (where e.is_registered and e.first_login_at is null)::int,
    count(*) filter (where e.activation_state = 'DORMANT')::int
  into v_total, v_invited, v_registered, v_first_login, v_active_30, v_never_login, v_dormant
  from enriched as e;

  select count(*)::int into v_properties_total from public.properties;

  -- Coverage: unique apartments with at least one non-revoked active access link.
  select count(distinct l.property_id)::int into v_properties_with_active_access
  from public.user_activation_link_base() as l
  where l.access_active;

  select
    count(*)::int,
    count(*) filter (where l.link_state in ('NOT_INVITED', 'ACCESS_REVOKED'))::int,
    count(*) filter (where l.link_state = 'INVITE_SENT')::int,
    count(*) filter (where l.link_state = 'ACCESS_ACTIVE')::int
  into v_links_total, v_links_not_invited, v_links_invite_sent, v_links_access_active
  from public.user_activation_link_base() as l;

  return jsonb_build_object(
    'total_owners', coalesce(v_total, 0),
    'invited', coalesce(v_invited, 0),
    'registered', coalesce(v_registered, 0),
    'first_login_completed', coalesce(v_first_login, 0),
    'active_last_30_days', coalesce(v_active_30, 0),
    'never_logged_in', coalesce(v_never_login, 0),
    'dormant', coalesce(v_dormant, 0),
    'activation_percent', case
      when coalesce(v_properties_total, 0) = 0 then 0
      else round(
        (coalesce(v_properties_with_active_access, 0)::numeric * 100)
          / v_properties_total,
        2
      )
    end,
    'properties_total', coalesce(v_properties_total, 0),
    'properties_with_active_owner', coalesce(v_properties_with_active_access, 0),
    'inactive_days', public.user_activation_inactive_days(),
    'online_minutes', public.user_activation_online_minutes(),
    'links_total', coalesce(v_links_total, 0),
    'links_not_invited', coalesce(v_links_not_invited, 0),
    'links_invite_sent', coalesce(v_links_invite_sent, 0),
    'links_access_active', coalesce(v_links_access_active, 0)
  );
end;
$fn$;

revoke all on function public.admin_user_activation_dashboard() from public, anon;
grant execute on function public.admin_user_activation_dashboard() to authenticated;

-- Single payload: metrics + drilldown arrays built from the same filters.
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
