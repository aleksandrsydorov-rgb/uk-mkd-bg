-- Allow Book admin UI to persist invite mail honesty (QUEUED/SENT/FAILED/COPY_LINK)
-- after create/resend + Email Core enqueue. Does not send mail.

begin;

create or replace function public.admin_set_property_invite_delivery(
  p_invite_id uuid,
  p_delivery_status text,
  p_delivery_channel text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_status text := upper(nullif(btrim(coalesce(p_delivery_status, '')), ''));
  v_channel text := nullif(btrim(coalesce(p_delivery_channel, '')), '');
  v_row public.property_access_invites%rowtype;
begin
  perform public.admin_assert_book_admin();
  if v_status is null then
    raise exception 'admin_set_property_invite_delivery: status required'
      using errcode = '22023';
  end if;
  -- Normalize honesty aliases used by Email Core client.
  if v_status = 'ACCEPTED' then
    v_status := 'SENT';
  end if;
  if v_status not in ('COPY_LINK', 'QUEUED', 'SENT', 'FAILED', 'PROVIDER_NOT_CONFIGURED', 'LOCAL_ONLY') then
    raise exception 'admin_set_property_invite_delivery: invalid status %', v_status
      using errcode = '22023';
  end if;

  update public.property_access_invites as i
     set delivery_status = v_status,
         delivery_channel = coalesce(v_channel, i.delivery_channel,
           case
             when v_status in ('QUEUED', 'SENT', 'FAILED') then 'email'
             else 'copy_link'
           end)
   where i.id = p_invite_id
  returning i.* into v_row;
  if not found then
    raise exception 'admin_set_property_invite_delivery: not found'
      using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'delivery_status', v_row.delivery_status,
    'delivery_channel', v_row.delivery_channel
  );
end;
$fn$;

revoke all on function public.admin_set_property_invite_delivery(uuid, text, text) from public, anon;
grant execute on function public.admin_set_property_invite_delivery(uuid, text, text) to authenticated;

commit;
