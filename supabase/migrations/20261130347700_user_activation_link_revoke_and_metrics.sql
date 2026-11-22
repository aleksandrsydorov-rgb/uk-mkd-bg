-- User Activation: apartment-scoped cabinet access revoke + link metrics.
--
-- «Связь» = одна актуальная строка собственника Книги с email (property_id + email).
-- Отключённые связи (cabinet_access_revoked_at) остаются в «Всего связей», но не
-- считаются «Доступ активен» и не восстанавливаются от refresh / resend invite.
-- Повторная активация — только через принятие нового приглашения (accept).

alter table public.property_registry_people
  add column if not exists cabinet_access_revoked_at timestamptz;

comment on column public.property_registry_people.cabinet_access_revoked_at is
  'When set, cabinet access for this owner row (email↔apartment) is revoked. Auth user is kept.';

create index if not exists property_registry_people_cabinet_revoked_idx
  on public.property_registry_people (property_id)
  where cabinet_access_revoked_at is not null;

-- ---------------------------------------------------------------------------
-- Access-ready: revoked rows never grant cabinet access
-- ---------------------------------------------------------------------------
create or replace function public.property_book_owner_row_access_ready(
  p_owner public.property_registry_people
)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_prop public.properties%rowtype;
begin
  if p_owner.relation_type is distinct from 'owner' then
    return false;
  end if;
  if p_owner.deregistered_at is not null then
    return false;
  end if;
  if p_owner.cabinet_access_revoked_at is not null then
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

  if v_prop.book_card_approved_at is null
     and coalesce(v_prop.book_card_legacy_access, false) is not true then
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
$function$;

-- Accept invite: clear revoke + enable voting (intentional re-activation only).
create or replace function public.property_book_activate_owner_after_invite()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_owner public.property_registry_people%rowtype;
  v_ok boolean := false;
begin
  if tg_op = 'UPDATE'
     and new.status = 'accepted'
     and old.status is distinct from 'accepted'
     and new.registry_people_id is not null
  then
    select r.* into v_owner
    from public.property_registry_people as r
    where r.id = new.registry_people_id
      and r.deregistered_at is null;
    if found then
      v_ok :=
        nullif(btrim(coalesce(v_owner.email, '')), '') is not null
        and position('@' in coalesce(v_owner.email, '')) > 0
        and v_owner.ownership_share_percent is not null
        and v_owner.ownership_share_percent > 0
        and (
          (v_owner.entity_kind = 'natural_person'
            and nullif(btrim(coalesce(v_owner.first_name, '')), '') is not null
            and nullif(btrim(coalesce(v_owner.last_name, '')), '') is not null)
          or (v_owner.entity_kind = 'legal_entity'
            and nullif(btrim(coalesce(v_owner.entity_name, '')), '') is not null
            and nullif(btrim(coalesce(v_owner.eik_bulstat, '')), '') is not null)
          or (v_owner.entity_kind = 'sole_trader'
            and (
              nullif(btrim(coalesce(v_owner.entity_name, '')), '') is not null
              or (
                nullif(btrim(coalesce(v_owner.first_name, '')), '') is not null
                and nullif(btrim(coalesce(v_owner.last_name, '')), '') is not null
              )
            ))
        );
      if v_ok then
        update public.property_registry_people as r
           set voting_eligible = true,
               cabinet_access_revoked_at = null,
               updated_at = now()
         where r.id = v_owner.id;
      end if;
    end if;
  end if;
  return new;
end;
$function$;

-- ---------------------------------------------------------------------------
-- Admin: revoke cabinet access for one Book owner row (email↔apartment)
-- ---------------------------------------------------------------------------
create or replace function public.admin_revoke_property_owner_cabinet_access(
  p_registry_people_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_owner public.property_registry_people%rowtype;
  v_email text;
  v_actor text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
begin
  perform public.admin_assert_book_admin();
  if auth.uid() is null then
    raise exception 'admin_revoke_property_owner_cabinet_access: not authenticated'
      using errcode = '28000';
  end if;

  select r.* into v_owner
  from public.property_registry_people as r
  where r.id = p_registry_people_id
  for update;
  if not found then
    raise exception 'admin_revoke_property_owner_cabinet_access: not found'
      using errcode = 'P0002';
  end if;
  if v_owner.relation_type is distinct from 'owner' or v_owner.deregistered_at is not null then
    raise exception 'admin_revoke_property_owner_cabinet_access: not an active owner'
      using errcode = 'P0001';
  end if;

  v_email := public.user_activation_normalize_email(v_owner.email);

  -- Idempotent: already revoked
  if v_owner.cabinet_access_revoked_at is not null
     and coalesce(v_owner.voting_eligible, false) is not true then
    return jsonb_build_object(
      'ok', true,
      'already_revoked', true,
      'registry_people_id', v_owner.id,
      'property_id', v_owner.property_id,
      'email', v_email,
      'cabinet_access_revoked_at', v_owner.cabinet_access_revoked_at
    );
  end if;

  update public.property_registry_people as r
     set voting_eligible = false,
         cabinet_access_revoked_at = coalesce(r.cabinet_access_revoked_at, now()),
         updated_at = now()
   where r.id = v_owner.id;

  -- Expire pending invites for this link only (do not touch other apartments).
  if v_email is not null then
    update public.property_access_invites as i
       set status = 'revoked'
     where i.property_id = v_owner.property_id
       and i.status = 'pending'
       and (
         i.registry_people_id = v_owner.id
         or lower(btrim(i.email)) = v_email
       );
  end if;

  perform public.property_book_sync_portal_owner_fields(v_owner.property_id);

  perform public.log_property_change(
    v_owner.property_id,
    'book_ui',
    'book',
    'update',
    jsonb_build_object(
      'kind', 'cabinet_access_revoked',
      'registry_people_id', v_owner.id,
      'email', v_email,
      'revoked_by', v_actor
    ),
    'cabinet_access_revoked'
  );

  perform public.user_activation_audit_write(
    'CABINET_ACCESS_REVOKED',
    v_email,
    jsonb_build_object(
      'registry_people_id', v_owner.id,
      'property_id', v_owner.property_id
    )
  );

  return jsonb_build_object(
    'ok', true,
    'already_revoked', false,
    'registry_people_id', v_owner.id,
    'property_id', v_owner.property_id,
    'email', v_email,
    'cabinet_access_revoked_at', now()
  );
end;
$fn$;

revoke all on function public.admin_revoke_property_owner_cabinet_access(bigint) from public, anon;
grant execute on function public.admin_revoke_property_owner_cabinet_access(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Link rows helper (Book owners with email; one row = one email↔apartment link)
-- DROP first: CREATE OR REPLACE cannot change OUT/RETURNS TABLE shape.
-- ---------------------------------------------------------------------------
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
      (p.book_card_approved_at is not null
        or coalesce(p.book_card_legacy_access, false)) as card_approved,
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

-- ---------------------------------------------------------------------------
-- Dashboard: keep people metrics; fix activation %; add link metrics
-- ---------------------------------------------------------------------------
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
  v_properties_with_active_owner int;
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

  -- Activation %: apartments with ≥1 registered owner who currently has cabinet access.
  select count(distinct l.property_id)::int into v_properties_with_active_owner
  from public.user_activation_link_base() as l
  where l.access_active and l.is_registered;

  select
    count(*)::int,
    count(*) filter (where l.link_state = 'NOT_INVITED')::int,
    count(*) filter (where l.link_state = 'INVITE_SENT')::int,
    count(*) filter (where l.link_state = 'ACCESS_ACTIVE')::int
  into v_links_total, v_links_not_invited, v_links_invite_sent, v_links_access_active
  from public.user_activation_link_base() as l;
  -- ACCESS_REVOKED counted inside NOT_INVITED bucket for the four overview cards
  -- (mutually exclusive: active > invite_sent > revoked/not_invited). Recompute:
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
        (coalesce(v_properties_with_active_owner, 0)::numeric * 100)
          / v_properties_total,
        1
      )
    end,
    'properties_total', coalesce(v_properties_total, 0),
    'properties_with_active_owner', coalesce(v_properties_with_active_owner, 0),
    'inactive_days', public.user_activation_inactive_days(),
    'online_minutes', public.user_activation_online_minutes(),
    -- Link group (email↔apartment). Total includes revoked links.
    'links_total', coalesce(v_links_total, 0),
    'links_not_invited', coalesce(v_links_not_invited, 0),
    'links_invite_sent', coalesce(v_links_invite_sent, 0),
    'links_access_active', coalesce(v_links_access_active, 0)
  );
end;
$fn$;

revoke all on function public.admin_user_activation_dashboard() from public, anon;
grant execute on function public.admin_user_activation_dashboard() to authenticated;

-- ---------------------------------------------------------------------------
-- Link list for Activation / Deactivation registries
-- ---------------------------------------------------------------------------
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
