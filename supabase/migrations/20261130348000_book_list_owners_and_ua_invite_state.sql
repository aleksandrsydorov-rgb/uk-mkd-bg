-- 1) Property Book list: return all active owners (id/name/email) for apartment rows.
-- 2) UA link_state: pending invite outranks revoke so status and action agree.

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
  owners jsonb,
  owner_phone text,
  owner_phone_secondary text,
  book_complete boolean,
  needs_clarification boolean,
  book_review_required boolean,
  book_card_approved boolean,
  book_card_approved_at timestamptz,
  book_card_version integer,
  book_card_legacy_access boolean,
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
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', o.id,
            'email', nullif(btrim(coalesce(o.email, '')), ''),
            'display_name', coalesce(
              nullif(
                case
                  when o.entity_kind in ('legal_entity', 'sole_trader')
                    then nullif(btrim(coalesce(o.entity_name, '')), '')
                  else nullif(btrim(concat_ws(' ', o.last_name, o.first_name, o.middle_name)), '')
                end,
                ''
              ),
              nullif(btrim(coalesce(o.email, '')), ''),
              ''
            )
          )
          order by o.id
        )
        from public.property_book_active_owners(p.id) as o
      ),
      '[]'::jsonb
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
    (p.book_card_approved_at is null),
    coalesce(p.book_review_required, false),
    (p.book_card_approved_at is not null),
    p.book_card_approved_at,
    p.book_card_version,
    coalesce(p.book_card_legacy_access, false),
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

-- Pending invite must not appear as «Не приглашён» while the action column says «Отправлено».
-- DROP first: CREATE OR REPLACE cannot change OUT/RETURNS TABLE shape.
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
