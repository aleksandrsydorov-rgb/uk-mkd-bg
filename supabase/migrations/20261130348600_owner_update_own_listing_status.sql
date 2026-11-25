-- Owner may toggle listing status (в собственности / на продаже) only for
-- apartments where owns_property is true. Direct UPDATE on public.properties
-- is denied to authenticated (42501); this SECURITY DEFINER RPC is the path.

create or replace function public.owner_update_own_listing_status(
  p_property_id bigint,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path to public
as $fn$
declare
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
  v_normalized text;
  v_row public.properties%rowtype;
begin
  if auth.uid() is null then
    raise exception 'owner_update_own_listing_status: not authenticated'
      using errcode = '28000';
  end if;

  if p_property_id is null then
    raise exception 'owner_update_own_listing_status: property required'
      using errcode = '22023';
  end if;

  if not public.owns_property(p_property_id) then
    raise exception 'owner_update_own_listing_status: not allowed'
      using errcode = '42501';
  end if;

  if v_status is null then
    raise exception 'owner_update_own_listing_status: status required'
      using errcode = '22023';
  end if;

  if v_status in ('на продаже', 'for_sale') then
    v_normalized := 'на продаже';
  elsif v_status in ('в собственности', 'owned', 'in_ownership') then
    v_normalized := 'в собственности';
  else
    raise exception 'owner_update_own_listing_status: invalid status'
      using errcode = '22023';
  end if;

  update public.properties
     set status = v_normalized
   where id = p_property_id
  returning * into v_row;

  if v_row.id is null then
    raise exception 'owner_update_own_listing_status: property not found'
      using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'ok', true,
    'property_id', v_row.id,
    'status', v_row.status
  );
end;
$fn$;

revoke all on function public.owner_update_own_listing_status(bigint, text) from public, anon;
grant execute on function public.owner_update_own_listing_status(bigint, text) to authenticated;

comment on function public.owner_update_own_listing_status(bigint, text) is
  'Owner cabinet: set listing status for an owned apartment only (no broad properties UPDATE grant).';
