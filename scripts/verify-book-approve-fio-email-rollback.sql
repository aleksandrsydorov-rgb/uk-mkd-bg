-- Book approve: natural FIO optional; email required (+ format). ROLLBACK only.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_pid bigint := 6; -- apt №2 on firstrun block
  v_oid bigint;
  v_first text;
  v_last text;
  v_email text;
  v_approved timestamptz;
  v_version int;
  v_val jsonb;
  v_err text;
  v_ok boolean;
  v_warn text;
  v_apt_count int;
  v_legacy1 boolean;
  v_legacy12 boolean;
  v_access boolean;
begin
  perform set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  select count(*) into v_apt_count from public.properties where archived_at is null;
  if v_apt_count <> 115 then
    raise exception 'FAIL apartment_count=% expected 115', v_apt_count;
  end if;
  raise notice 'OK apartments=115';

  select coalesce(bool_or(book_card_legacy_access), false) into v_legacy1
  from public.properties where apartment_number::text in ('1','01') and archived_at is null;
  select coalesce(bool_or(book_card_legacy_access), false) into v_legacy12
  from public.properties where apartment_number::text in ('12','012') and archived_at is null;
  if v_legacy1 is not true or v_legacy12 is not true then
    raise exception 'FAIL legacy access apt1=% apt12=%', v_legacy1, v_legacy12;
  end if;
  raise notice 'OK legacy_access apt1/12';

  select r.id, r.first_name, r.last_name, r.email, p.book_card_approved_at, p.book_card_version
    into v_oid, v_first, v_last, v_email, v_approved, v_version
  from public.property_registry_people r
  join public.properties p on p.id = r.property_id
  where r.property_id = v_pid
    and r.relation_type = 'owner'
    and r.deregistered_at is null
  order by r.id
  limit 1;
  if v_oid is null then
    raise exception 'FAIL apt2 owner missing';
  end if;
  if v_approved is not null then
    raise exception 'FAIL apt2 already approved — abort';
  end if;

  -- Source: validate must not emit natural_name_required; email format gate present
  if position('natural_name_required' in pg_get_functiondef(
       'public.property_book_validate_owners_payload(text,numeric,numeric,text,jsonb)'::regprocedure
     )) > 0 then
    raise exception 'FAIL validate still emits natural_name_required';
  end if;
  if position('owner_email_invalid' in pg_get_functiondef(
       'public.property_book_validate_owners_payload(text,numeric,numeric,text,jsonb)'::regprocedure
     )) = 0 then
    raise exception 'FAIL validate missing owner_email_invalid';
  end if;
  if position('legal_name_required' in pg_get_functiondef(
       'public.property_book_validate_owners_payload(text,numeric,numeric,text,jsonb)'::regprocedure
     )) = 0 then
    raise exception 'FAIL legal_name_required removed';
  end if;
  raise notice 'OK validate_source';

  -- A) empty first + last_name Збигнев + valid email → no name/email warn
  update public.property_registry_people
     set first_name = null, middle_name = null, last_name = 'Збигнев', email = '2@i.ua'
   where id = v_oid;
  v_val := public.property_book_validate(v_pid);
  v_warn := coalesce(v_val -> 'warnings', '[]'::jsonb)::text;
  if v_warn like '%natural_name_required%' then
    raise exception 'FAIL A natural_name still blocks: %', v_val;
  end if;
  if v_warn like '%owner_email%' then
    raise exception 'FAIL A email warn unexpected: %', v_val;
  end if;
  begin
    perform public.admin_approve_property_book_card(v_pid, v_version);
    -- roll back via outer transaction; mark success path
    raise notice 'OK A approve_would_succeed_empty_first_zbigniew';
  exception when others then
    v_err := sqlerrm;
    raise exception 'FAIL A approve blocked: %', v_err;
  end;
  -- undo approve side-effects inside this txn by restoring approved_at null later via rollback

  -- Reset approval if it landed (still inside outer BEGIN…ROLLBACK)
  update public.properties
     set book_card_approved_at = null,
         book_card_approved_by = null,
         book_card_approved_roster = null,
         book_card_version = v_version,
         book_review_required = true
   where id = v_pid;

  -- B) empty first+last + valid email → approve OK
  update public.property_registry_people
     set first_name = null, middle_name = null, last_name = null, email = '2@i.ua'
   where id = v_oid;
  v_val := public.property_book_validate(v_pid);
  if (v_val -> 'warnings')::text like '%natural_name_required%' then
    raise exception 'FAIL B natural_name: %', v_val;
  end if;
  begin
    perform public.admin_approve_property_book_card(v_pid, v_version);
    raise notice 'OK B approve_would_succeed_empty_fio';
  exception when others then
    raise exception 'FAIL B approve: %', sqlerrm;
  end;
  update public.properties
     set book_card_approved_at = null,
         book_card_approved_by = null,
         book_card_approved_roster = null,
         book_card_version = v_version,
         book_review_required = true
   where id = v_pid;

  -- C) FIO filled + empty email → owner_email_required; approve fails
  update public.property_registry_people
     set first_name = 'Иван', last_name = 'Тестов', email = null
   where id = v_oid;
  v_val := public.property_book_validate(v_pid);
  if (v_val -> 'warnings')::text not like '%owner_email_required%' then
    raise exception 'FAIL C expected owner_email_required: %', v_val;
  end if;
  v_ok := false;
  begin
    perform public.admin_approve_property_book_card(v_pid, v_version);
    v_ok := true;
  exception when others then
    v_err := sqlerrm;
    if position('owner_email_required' in v_err) = 0
       and position('validation_failed' in v_err) = 0 then
      raise exception 'FAIL C unexpected err: %', v_err;
    end if;
  end;
  if v_ok then
    raise exception 'FAIL C approve must fail without email';
  end if;
  raise notice 'OK C approve_rejected_empty_email';

  -- D) invalid email format → owner_email_invalid; direct RPC reject
  update public.property_registry_people
     set first_name = 'Иван', last_name = 'Тестов', email = 'not-an-email'
   where id = v_oid;
  v_val := public.property_book_validate(v_pid);
  if (v_val -> 'warnings')::text not like '%owner_email_invalid%' then
    raise exception 'FAIL D expected owner_email_invalid: %', v_val;
  end if;
  v_ok := false;
  begin
    perform public.admin_approve_property_book_card(v_pid, v_version);
    v_ok := true;
  exception when others then
    v_err := sqlerrm;
    if position('owner_email_invalid' in v_err) = 0
       and position('validation_failed' in v_err) = 0 then
      raise exception 'FAIL D unexpected err: %', v_err;
    end if;
  end;
  if v_ok then
    raise exception 'FAIL D approve must fail invalid email';
  end if;
  raise notice 'OK D approve_rejected_invalid_email';

  -- E) legal_entity still requires entity_name (unchanged)
  v_val := public.property_book_validate_owners_payload(
    'Жилое', 35.35, 0.692, 'sole',
    jsonb_build_array(jsonb_build_object(
      'entity_kind', 'legal_entity',
      'entity_name', null,
      'eik_bulstat', '123456789',
      'email', 'legal@example.com',
      'ownership_share_percent', 100
    ))
  );
  if (v_val -> 'warnings')::text not like '%legal_name_required%' then
    raise exception 'FAIL E legal_name_required missing: %', v_val;
  end if;
  raise notice 'OK E legal_name_still_required';

  -- Access not opened by email alone before approve
  update public.property_registry_people
     set first_name = null, last_name = 'Збигнев', email = '2@i.ua'
   where id = v_oid;
  select public.property_book_owner_row_access_ready(r.*) into v_access
  from public.property_registry_people r where r.id = v_oid;
  if v_access is true then
    raise exception 'FAIL access_ready true before approve';
  end if;
  raise notice 'OK access_not_ready_before_approve';

  -- Restore row values for safety inside txn (outer ROLLBACK still wins)
  update public.property_registry_people
     set first_name = v_first, last_name = v_last, email = v_email
   where id = v_oid;
  update public.properties
     set book_card_approved_at = null,
         book_card_approved_by = null,
         book_card_approved_roster = null,
         book_card_version = v_version
   where id = v_pid;

  raise notice 'PASS fio_optional_email_required';
end;
$$;

rollback;
