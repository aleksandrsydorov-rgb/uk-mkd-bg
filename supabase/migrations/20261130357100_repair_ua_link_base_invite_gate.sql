-- Repair: user_activation_link_base may still be the pre-47900 shape
-- (no invite_card_ok / invite_transfer_ok) even when 47900/48000 are marked applied.
-- admin_user_activation_overview then fails with:
--   42703 | column l.invite_card_ok does not exist
-- Restore the 48000 link_base shape and keep links RPC aligned with invite gate fields.


begin;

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
      (p.book_card_approved_at is not null
        or coalesce(p.book_card_legacy_access, false)) as card_approved,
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
      when l.has_pending_invite then 'INVITE_SENT'
      when l.access_revoked then 'ACCESS_REVOKED'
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
  to authenticated, service_role;

commit;
