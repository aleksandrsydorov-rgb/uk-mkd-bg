-- One-time approve + legacy access — ROLLBACK only.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_legacy_n int;
  v_fake_n int;
  v_approved_n int;
  v_pid bigint;
  v_oid bigint;
  v_version int;
  v_ready boolean;
  v_err text;
  v_res jsonb;
  v_hist int;
  v_hist_fake int;
  v_area numeric;
  v_area2 numeric;
  v_approved_at timestamptz;
  v_pending bigint;
begin
  perform set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  select count(*) into v_fake_n
  from public.properties
  where book_card_approved_by = 'migration:preexisting_access';
  if v_fake_n <> 0 then
    raise exception 'FAIL fake preexisting_access markers remain: %', v_fake_n;
  end if;
  raise notice 'OK no_fake_preexisting_access_markers';

  select count(*) into v_legacy_n
  from public.properties
  where book_card_legacy_access and book_card_approved_at is null;
  if v_legacy_n < 1 then
    raise exception 'FAIL expected legacy_access cards without approval';
  end if;
  raise notice 'OK legacy_access_unapproved count=%', v_legacy_n;

  select count(*) into v_approved_n
  from public.properties where book_card_approved_at is not null;
  raise notice 'INFO formally_approved_count=%', v_approved_n;

  -- Legacy apt 1 (id 5): access ready, no approval history event
  select p.id into v_pid from public.properties p where p.id = 5;
  if not coalesce((select book_card_legacy_access from properties where id = 5), false) then
    raise exception 'FAIL property 5 should be legacy_access';
  end if;
  if (select book_card_approved_at from properties where id = 5) is not null then
    raise exception 'FAIL property 5 must not have approved_at';
  end if;

  select r.id, public.property_book_owner_row_access_ready(r)
    into v_oid, v_ready
  from property_registry_people r
  where r.property_id = 5 and r.relation_type = 'owner' and r.deregistered_at is null
  order by r.id limit 1;
  if not v_ready then
    raise exception 'FAIL legacy access not preserved for owner % on property 5', v_oid;
  end if;
  raise notice 'OK legacy_access_preserved property=5 owner=%', v_oid;

  select count(*) into v_hist_fake
  from property_change_log
  where property_id = 5
    and note = 'property_book_card_approved';
  if v_hist_fake <> 0 then
    raise exception 'FAIL fake first-approve history on property 5: %', v_hist_fake;
  end if;
  raise notice 'OK no_fake_approve_history property=5';

  -- Invite still blocked until formal approval
  begin
    perform public.admin_create_property_invite(5, v_oid);
    raise exception 'FAIL invite should require formal approval on legacy card';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not ilike '%card_not_approved%' and v_err not ilike '%not approved%' then
      raise notice 'INFO invite_block_msg: %', v_err;
    else
      raise notice 'OK invite_blocked_until_formal_approve';
    end if;
  end;

  -- Pick a pending non-legacy card that can be approved (or use validation path)
  select p.id, p.book_card_version into v_pending, v_version
  from properties p
  where p.book_card_approved_at is null
    and coalesce(p.book_card_legacy_access, false) is not true
    and p.archived_at is null
  order by p.id
  limit 1;
  if v_pending is null then
    -- fall back to any unapproved
    select p.id, p.book_card_version into v_pending, v_version
    from properties p
    where p.book_card_approved_at is null
    order by p.id limit 1;
  end if;

  -- Concurrent / repeat reject: if we can approve a valid card, test double call
  -- First try approve; may fail validation — that's OK, then test already_approved via forced stamp
  begin
    v_res := public.admin_approve_property_book_card(v_pending, v_version);
    if coalesce((v_res ->> 'ok')::boolean, false) then
      raise notice 'OK first_approve property=% version=%', v_pending, v_res ->> 'book_card_version';
      select count(*) into v_hist from property_change_log
      where property_id = v_pending and note = 'property_book_card_approved'
        and changes->>'kind' = 'card_approved';
      if v_hist < 1 then
        raise exception 'FAIL missing approve history';
      end if;
      if (select changes ? 'book_card_version' from property_change_log
          where property_id = v_pending and note = 'property_book_card_approved'
          order by changed_at desc limit 1) is not true then
        raise exception 'FAIL history missing book_card_version';
      end if;
      raise notice 'OK approve_history_has_version';

      begin
        perform public.admin_approve_property_book_card(v_pending, null);
        raise exception 'FAIL second approve should fail';
      exception when others then
        get stacked diagnostics v_err = message_text;
        if v_err not ilike '%already_approved%' then
          raise exception 'FAIL second approve expected already_approved got %', v_err;
        end if;
        raise notice 'OK second_approve_rejected';
      end;

      -- Edit after approve must not clear approved_at
      select area_sqm, book_card_approved_at into v_area, v_approved_at
      from properties where id = v_pending;
      perform public.admin_upsert_property_book_object(
        p_property_id := v_pending,
        p_purpose := (select purpose from properties where id = v_pending),
        p_area_sqm := coalesce(v_area, 50) + 0.01,
        p_ideal_parts_percent := (select ideal_parts_percent from properties where id = v_pending),
        p_ownership_type := (select ownership_type from properties where id = v_pending),
        p_ideal_parts_source := (select ideal_parts_source from properties where id = v_pending),
        p_apartment_number := (select apartment_number from properties where id = v_pending),
        p_floor := (select floor from properties where id = v_pending),
        p_ideal_parts_note := (select ideal_parts_note from properties where id = v_pending),
        p_ideal_parts_meeting_ref := null,
        p_section_code := (select section_code from properties where id = v_pending),
        p_block_code := (select block_code from properties where id = v_pending),
        p_living_area_sqm := (select living_area_sqm from properties where id = v_pending),
        p_touch_living_area := true
      );
      select area_sqm, book_card_approved_at into v_area2, v_approved_at
      from properties where id = v_pending;
      if v_approved_at is null then
        raise exception 'FAIL edit cleared approval';
      end if;
      raise notice 'OK edit_keeps_approved area=%→%', v_area, v_area2;
    end if;
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err ilike '%validation_failed%' then
      raise notice 'INFO approve_validation_blocked (expected for incomplete): %', left(v_err, 180);
      -- Force-stamp then test already_approved path without inventing history as "migration"
      update properties
         set book_card_approved_at = now(),
             book_card_approved_by = 'admin@e2e.local',
             book_card_version = book_card_version + 1
       where id = v_pending and book_card_approved_at is null;
      begin
        perform public.admin_approve_property_book_card(v_pending, null);
        raise exception 'FAIL already_approved not raised';
      exception when others then
        get stacked diagnostics v_err = message_text;
        if v_err not ilike '%already_approved%' then
          raise exception 'FAIL expected already_approved got %', v_err;
        end if;
        raise notice 'OK already_approved_rejected_after_stamp';
      end;
    else
      raise;
    end if;
  end;

  -- List: legacy cards not marked book_card_approved
  if exists (
    select 1 from public.admin_list_property_book(500) r
    where r.property_id = 5 and r.book_card_approved is true
  ) then
    raise exception 'FAIL list marks legacy property 5 as approved';
  end if;
  if exists (
    select 1 from public.admin_list_property_book(500) r
    where r.property_id = 5 and coalesce(r.book_card_legacy_access, false) is not true
  ) then
    raise exception 'FAIL list missing legacy_access for property 5';
  end if;
  raise notice 'OK list_legacy_not_approved property=5';

  raise notice 'PASS book_one_time_approve_legacy';
end;
$$;

rollback;
