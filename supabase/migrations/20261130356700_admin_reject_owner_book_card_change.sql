-- Admin may reject owner Book card change proposals (keep live values unchanged).

begin;

create or replace function public.admin_reject_owner_book_card_change(
  p_request_id bigint,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_admin text := convert_from(decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'), 'utf8');
  v_req public.property_book_clarification_requests%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'admin_reject_owner_book_card_change: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_reject_owner_book_card_change: not allowed'
      using errcode = '42501';
  end if;

  select * into v_req
  from public.property_book_clarification_requests as r
  where r.id = p_request_id
  for update;

  if v_req.id is null then
    raise exception 'admin_reject_owner_book_card_change: not found'
      using errcode = 'P0002';
  end if;
  if v_req.channel is distinct from 'owner_card_change'
     or v_req.status is distinct from 'open' then
    raise exception 'admin_reject_owner_book_card_change: not open'
      using errcode = '22023';
  end if;

  update public.property_book_clarification_requests as r
     set status = 'rejected',
         resolved_at = timezone('utc', now()),
         message_text = case
           when v_note is null then r.message_text
           else r.message_text || E'\n\n[admin reject] ' || v_note
         end
   where r.id = v_req.id;

  -- Proposal closed. Later migration 56900 clears book_review_required for approved cards.
  perform public.log_property_change(
    v_req.property_id,
    'book_ui',
    'book',
    'update',
    jsonb_build_object(
      'kind', 'owner_book_card_change_rejected',
      'request_id', v_req.id,
      'proposed', coalesce(v_req.proposed_patch, '{}'::jsonb),
      'note', v_note
    ),
    'admin rejected owner Book card changes; live values unchanged'
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', v_req.id,
    'property_id', v_req.property_id,
    'status', 'rejected',
    'book_review_required', (
      select coalesce(p.book_review_required, false)
      from public.properties as p
      where p.id = v_req.property_id
    )
  );
end;
$fn$;

revoke all on function public.admin_reject_owner_book_card_change(bigint, text)
  from public, anon;
grant execute on function public.admin_reject_owner_book_card_change(bigint, text)
  to authenticated;

commit;
