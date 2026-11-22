-- Allow cabinet invite after a confirmed access-email transfer even when the
-- Property Book card is not yet approved. Access switch itself already does not
-- depend on the card; invite is a separate step.

create or replace function public.admin_create_property_invite(
  p_property_id bigint,
  p_registry_people_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_owner public.property_registry_people%rowtype;
  v_staff integer := public.current_staff_id();
  v_token text;
  v_hash text;
  v_id uuid;
  v_expires timestamptz := now() + interval '24 hours';
  v_email text;
  v_card_ok boolean;
  v_access_transfer_ok boolean;
begin
  perform public.admin_assert_book_admin();

  if not exists (select 1 from public.properties as p where p.id = p_property_id) then
    raise exception 'admin_create_property_invite: property not found'
      using errcode = 'P0002';
  end if;

  v_card_ok := public.property_book_card_is_approved(p_property_id);
  v_access_transfer_ok := exists (
    select 1
    from public.property_owner_access_email_changes as c
    where c.registry_people_id = p_registry_people_id
      and c.property_id = p_property_id
      and c.status = 'confirmed'
      and c.access_switched_at is not null
  );

  if not v_card_ok and not v_access_transfer_ok then
    raise exception 'admin_create_property_invite: card_not_approved — approve Book card first'
      using errcode = 'P0001';
  end if;

  select r.* into v_owner
  from public.property_registry_people as r
  where r.id = p_registry_people_id
    and r.property_id = p_property_id
    and r.relation_type = 'owner'
    and r.deregistered_at is null;
  if not found then
    raise exception 'admin_create_property_invite: not a current Book owner'
      using errcode = 'P0002';
  end if;

  v_email := lower(nullif(btrim(coalesce(v_owner.email, '')), ''));
  if v_email is null or position('@' in v_email) = 0 then
    raise exception 'admin_create_property_invite: email required'
      using errcode = '22023';
  end if;

  update public.property_access_invites as i
     set status = 'expired'
   where i.property_id = p_property_id
     and (
       i.registry_people_id = p_registry_people_id
       or lower(i.email) = v_email
     )
     and i.status = 'pending';

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(v_token, 'sha256'), 'hex');

  insert into public.property_access_invites (
    property_id, email, token_hash, status, expires_at, invited_by_staff_id,
    registry_people_id, delivery_channel, delivery_status
  ) values (
    p_property_id, v_email, v_hash, 'pending', v_expires, v_staff,
    p_registry_people_id, 'copy_link', 'COPY_LINK'
  )
  returning id into v_id;

  return jsonb_build_object(
    'id', v_id,
    'property_id', p_property_id,
    'registry_people_id', p_registry_people_id,
    'email', v_email,
    'expires_at', v_expires,
    'token', v_token,
    'status', 'pending',
    'delivery_channel', 'copy_link',
    'delivery_status', 'COPY_LINK',
    'email_sent', false,
    'profile_incomplete', not public.property_book_owner_row_access_ready(v_owner)
  );
end;
$function$;

revoke all on function public.admin_create_property_invite(bigint, bigint) from public, anon;
grant execute on function public.admin_create_property_invite(bigint, bigint) to authenticated;
grant execute on function public.admin_create_property_invite(bigint, bigint) to service_role;
