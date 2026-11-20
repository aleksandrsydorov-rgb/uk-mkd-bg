-- Expose book card approval fields on get/list; bump version on object upsert.
begin;

create or replace function public.admin_get_property_book(p_property_id bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_prop public.properties%rowtype;
  v_owners jsonb;
  v_validation jsonb;
begin
  perform public.admin_assert_book_admin();
  select p.* into v_prop
  from public.properties as p
  where p.id = p_property_id;
  if not found then
    raise exception 'admin_get_property_book: not found'
      using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(to_jsonb(o) order by o.id), '[]'::jsonb)
    into v_owners
  from public.property_book_active_owners(p_property_id) as o;

  v_validation := public.property_book_validate(p_property_id);

  return jsonb_build_object(
    'property', jsonb_build_object(
      'id', v_prop.id,
      'apartment_number', v_prop.apartment_number,
      'floor', v_prop.floor,
      'section_code', v_prop.section_code,
      'block_code', v_prop.block_code,
      'purpose', v_prop.purpose,
      'area_sqm', v_prop.area_sqm,
      'living_area_sqm', v_prop.living_area_sqm,
      'ideal_parts_percent', v_prop.ideal_parts_percent,
      'ideal_parts_source', v_prop.ideal_parts_source,
      'ideal_parts_note', v_prop.ideal_parts_note,
      'ideal_parts_meeting_ref', v_prop.ideal_parts_meeting_ref,
      'ownership_type', v_prop.ownership_type,
      'owner_email', v_prop.owner_email,
      'owner_name', v_prop.owner_name,
      'owner_phone', v_prop.owner_phone,
      'book_card_approved_at', v_prop.book_card_approved_at,
      'book_card_approved_by', v_prop.book_card_approved_by,
      'book_card_approved_roster', v_prop.book_card_approved_roster,
      'book_card_version', v_prop.book_card_version,
      'book_card_approved', v_prop.book_card_approved_at is not null,
      'book_review_required', coalesce(v_prop.book_review_required, false)
    ),
    'owners', v_owners,
    'validation', v_validation,
    'approval_blockers', case
      when v_prop.book_card_approved_at is not null then '[]'::jsonb
      else coalesce(v_validation -> 'errors', '[]'::jsonb)
           || coalesce(v_validation -> 'warnings', '[]'::jsonb)
    end
  );
end;
$fn$;

revoke all on function public.admin_get_property_book(bigint) from public, anon;
grant execute on function public.admin_get_property_book(bigint) to authenticated;
grant execute on function public.admin_get_property_book(bigint) to service_role;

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
  owner_phone text,
  owner_phone_secondary text,
  book_complete boolean,
  needs_clarification boolean,
  book_review_required boolean,
  book_card_approved boolean,
  book_card_approved_at timestamptz,
  book_card_version integer,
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
    -- List "needs clarification" badge = not yet first-approved (distinct from field incompleteness).
    (p.book_card_approved_at is null),
    coalesce(p.book_review_required, false),
    (p.book_card_approved_at is not null),
    p.book_card_approved_at,
    p.book_card_version,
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

commit;
