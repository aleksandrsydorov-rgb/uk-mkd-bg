-- property_change_log.entity allows only property|owner|book.
-- Apply/reject incorrectly logged entity='admin' → 23514.

begin;

create or replace function public.admin_apply_owner_book_card_change(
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
  v_diff jsonb;
  v_key text;
  v_to jsonb;
  v_applied jsonb := '{}'::jsonb;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'admin_apply_owner_book_card_change: not authenticated'
      using errcode = '28000';
  end if;
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_apply_owner_book_card_change: not allowed'
      using errcode = '42501';
  end if;

  select * into v_req
  from public.property_book_clarification_requests as r
  where r.id = p_request_id
  for update;

  if v_req.id is null then
    raise exception 'admin_apply_owner_book_card_change: not found'
      using errcode = 'P0002';
  end if;
  if v_req.channel is distinct from 'owner_card_change' or v_req.status is distinct from 'open' then
    raise exception 'admin_apply_owner_book_card_change: not open'
      using errcode = '22023';
  end if;

  v_diff := coalesce(v_req.proposed_patch, '{}'::jsonb);

  for v_key in select * from jsonb_object_keys(v_diff)
  loop
    v_to := v_diff -> v_key -> 'to';

    if v_key in ('area_sqm', 'floor', 'purpose', 'ideal_parts_percent') then
      if v_key = 'area_sqm' then
        update public.properties
           set area_sqm = nullif(v_to #>> '{}', '')::numeric
         where id = v_req.property_id;
      elsif v_key = 'floor' then
        update public.properties
           set floor = nullif(v_to #>> '{}', '')::integer
         where id = v_req.property_id;
      elsif v_key = 'purpose' then
        update public.properties
           set purpose = nullif(v_to #>> '{}', '')
         where id = v_req.property_id;
      elsif v_key = 'ideal_parts_percent' then
        update public.properties
           set ideal_parts_percent = nullif(v_to #>> '{}', '')::numeric
         where id = v_req.property_id;
      end if;
      v_applied := v_applied || jsonb_build_object(v_key, v_diff -> v_key);
    elsif v_key in (
      'first_name', 'middle_name', 'last_name', 'phone', 'phone_secondary',
      'email', 'ownership_share_percent'
    ) then
      if v_req.registry_people_id is null then
        raise exception 'admin_apply_owner_book_card_change: owner row missing'
          using errcode = '22023';
      end if;
      if v_key = 'first_name' then
        update public.property_registry_people
           set first_name = nullif(v_to #>> '{}', ''), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'middle_name' then
        update public.property_registry_people
           set middle_name = nullif(v_to #>> '{}', ''), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'last_name' then
        update public.property_registry_people
           set last_name = nullif(v_to #>> '{}', ''), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'phone' then
        update public.property_registry_people
           set phone = nullif(v_to #>> '{}', ''), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'phone_secondary' then
        update public.property_registry_people
           set phone_secondary = nullif(v_to #>> '{}', ''), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'email' then
        update public.property_registry_people
           set email = lower(nullif(v_to #>> '{}', '')), updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      elsif v_key = 'ownership_share_percent' then
        update public.property_registry_people
           set ownership_share_percent = nullif(v_to #>> '{}', '')::numeric,
               updated_at = timezone('utc', now())
         where id = v_req.registry_people_id;
      end if;
      v_applied := v_applied || jsonb_build_object(v_key, v_diff -> v_key);
    end if;
  end loop;

  perform public.property_book_sync_portal_owner_fields(v_req.property_id);

  update public.property_book_clarification_requests as r
     set status = 'applied',
         resolved_at = timezone('utc', now()),
         message_text = case
           when v_note is null then r.message_text
           else r.message_text || E'\n\n[admin] ' || v_note
         end
   where r.id = v_req.id;

  perform public.log_property_change(
    v_req.property_id,
    'book_ui',
    'book',
    'update',
    jsonb_build_object(
      'kind', 'owner_book_card_change_applied',
      'request_id', v_req.id,
      'applied', v_applied
    ),
    'admin applied owner Book card changes; card still needs confirmation if review_required'
  );

  return jsonb_build_object(
    'ok', true,
    'request_id', v_req.id,
    'property_id', v_req.property_id,
    'applied', v_applied,
    'book_review_required', (
      select coalesce(p.book_review_required, false)
      from public.properties as p
      where p.id = v_req.property_id
    )
  );
end;
$fn$;

revoke all on function public.admin_apply_owner_book_card_change(bigint, text)
  from public, anon;
grant execute on function public.admin_apply_owner_book_card_change(bigint, text)
  to authenticated;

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
