-- Legal-entity representative email rebinds access: do not auto-grant cabinet access.
-- Keep ownership/share; revoke pending old invites (existing); voting_eligible=false until invite accept.
begin;

CREATE OR REPLACE FUNCTION public.admin_update_legal_entity_representative(p_registry_people_id bigint, p_representative_name text, p_representative_email text, p_document_type text DEFAULT NULL::text, p_document_number text DEFAULT NULL::text, p_document_date date DEFAULT NULL::date, p_supporting_document_path text DEFAULT NULL::text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $fn$
declare
  v_row public.property_registry_people%rowtype;
  v_name text := nullif(btrim(coalesce(p_representative_name, '')), '');
  v_email text := lower(nullif(btrim(coalesce(p_representative_email, '')), ''));
  v_doc_type text := nullif(btrim(coalesce(p_document_type, '')), '');
  v_doc_num text := nullif(btrim(coalesce(p_document_number, '')), '');
  v_sup text := nullif(btrim(coalesce(p_supporting_document_path, '')), '');
  v_prev_email text;
  v_id bigint;
  v_actor text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
begin
  perform public.admin_assert_book_admin();
  if v_name is null or v_email is null then
    raise exception 'admin_update_legal_entity_representative: name and email required'
      using errcode = '22023';
  end if;
  if v_doc_type is null or v_doc_num is null or p_document_date is null or v_sup is null then
    raise exception 'admin_update_legal_entity_representative: supporting documents required'
      using errcode = '22023';
  end if;

  select r.* into v_row
  from public.property_registry_people as r
  where r.id = p_registry_people_id
  for update;

  if not found then
    raise exception 'admin_update_legal_entity_representative: not found' using errcode = 'P0002';
  end if;
  if v_row.entity_kind is distinct from 'legal_entity'
     or v_row.relation_type is distinct from 'owner'
     or v_row.deregistered_at is not null
  then
    raise exception 'admin_update_legal_entity_representative: active legal_entity owner required'
      using errcode = 'P0001';
  end if;

  v_prev_email := lower(nullif(btrim(coalesce(v_row.email, '')), ''));

  -- Close previous open representative rows (immutable history)
  update public.legal_entity_representatives as x
     set valid_until = current_date
   where x.registry_people_id = p_registry_people_id
     and x.valid_until is null;

  insert into public.legal_entity_representatives (
    property_id, registry_people_id, representative_name, representative_email,
    document_type, document_number, document_date, supporting_document_path,
    valid_from, created_by_email, note
  ) values (
    v_row.property_id, p_registry_people_id, v_name, v_email,
    v_doc_type, v_doc_num, p_document_date, v_sup,
    current_date, v_actor, nullif(btrim(coalesce(p_note, '')), '')
  )
  returning id into v_id;

  -- Revoke former representative pending invites (ownership entity unchanged)
  if v_prev_email is not null and v_prev_email is distinct from v_email then
    update public.property_access_invites as i
       set status = 'expired'
     where i.property_id = v_row.property_id
       and i.status = 'pending'
       and lower(btrim(i.email)) = v_prev_email;
  end if;

  perform public.property_book_set_mutating(true);
  update public.property_registry_people as r
     set email = v_email,
         voting_eligible = case
           when v_prev_email is distinct from v_email then false
           else r.voting_eligible
         end,
         updated_at = now()
   where r.id = p_registry_people_id;

  perform public.property_book_sync_portal_owner_fields(v_row.property_id);
  perform public.property_book_set_mutating(false);

  perform public.log_property_change(
    v_row.property_id, 'book_ui', 'owner', 'update',
    jsonb_build_object(
      'representative_change', true,
      'registry_people_id', p_registry_people_id,
      'previous_representative_email', v_prev_email,
      'representative_email', v_email,
      'ownership_unchanged', true,
    'access_pending_invite', (v_prev_email is distinct from v_email),
      'legal_entity_100_pct_preserved', true
    ),
    'legal_entity_representative_updated'
  );

  perform public.ownership_change_notify(
    null, v_row.property_id, 'representative_changed',
    array[v_email],
    jsonb_build_object('representative_id', v_id)
  );

  return jsonb_build_object(
    'ok', true,
    'representative_id', v_id,
    'ownership_unchanged', true,
    'access_pending_invite', (v_prev_email is distinct from v_email),
    'registry_people_id', p_registry_people_id,
    'previous_representative_email', v_prev_email
  );
exception
  when others then
    perform public.property_book_set_mutating(false);
    raise;
end;
$fn$;

revoke all on function public.admin_update_legal_entity_representative(bigint, text, text, text, text, date, text, text) from public, anon;
grant execute on function public.admin_update_legal_entity_representative(bigint, text, text, text, text, date, text, text) to authenticated;

commit;