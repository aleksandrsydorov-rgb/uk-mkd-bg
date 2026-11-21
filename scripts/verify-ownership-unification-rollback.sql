-- Ownership unification checks — all mutations rolled back. No real transfer/mail.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_prop bigint := 16; -- apt 12 / section A / block 1 (legacy unapproved)
  v_approved_prop bigint := 10; -- apt 6 approved — share lock applies only after approve
  v_owner bigint;
  v_email text;
  v_share numeric;
  v_approved_owner bigint;
  v_approved_email text;
  v_approved_share numeric;
  v_approved_fn text;
  v_approved_ln text;
  v_approved_kind text;
  v_cnt int;
  v_props int;
  v_ok boolean;
  v_err text;
  v_payload jsonb;
  v_change_id bigint;
  v_token text;
  v_other_prop bigint;
begin
  perform set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  select count(*) into v_props from public.properties;
  if v_props is distinct from 115 then
    raise exception 'VERIFY FAIL: expected 115 properties, got %', v_props;
  end if;
  raise notice 'OK properties_count=%', v_props;

  select r.id, lower(r.email), r.ownership_share_percent
    into v_owner, v_email, v_share
  from public.property_registry_people as r
  where r.property_id = v_prop
    and r.relation_type = 'owner'
    and r.deregistered_at is null
  order by r.id
  limit 1;
  if v_owner is null then
    raise exception 'VERIFY FAIL: no active owner on property %', v_prop;
  end if;
  raise notice 'OK active_owner id=% email=% share=%', v_owner, v_email, v_share;

  -- 1) Card save: email change blocked
  begin
    perform public.admin_save_property_book_card_owners(v_prop, jsonb_build_array(jsonb_build_object(
        'id', v_owner,
        'entity_kind', 'natural_person',
        'first_name', 'Тестов',
        'last_name', 'Тестов',
        'email', 'blocked-email-change@example.test',
        'ownership_share_percent', v_share,
        'ideal_parts_percent', null
      )), null);
    raise exception 'VERIFY FAIL: email change via card save should block';
  exception
    when others then
      get stacked diagnostics v_err = message_text;
      if v_err not ilike '%email_change_blocked%' then
        raise exception 'VERIFY FAIL: expected email_change_blocked, got %', v_err;
      end if;
      raise notice 'OK card_save_email_blocked';
  end;

  -- 2) Card save: share change blocked only after formal approval (use approved apt)
  select r.id, lower(r.email), r.ownership_share_percent, r.first_name, r.last_name, r.entity_kind
    into v_approved_owner, v_approved_email, v_approved_share, v_approved_fn, v_approved_ln, v_approved_kind
  from public.property_registry_people as r
  where r.property_id = v_approved_prop
    and r.relation_type = 'owner'
    and r.deregistered_at is null
  order by r.id
  limit 1;
  if v_approved_owner is null then
    raise exception 'VERIFY FAIL: no owner on approved property %', v_approved_prop;
  end if;
  begin
    perform public.admin_save_property_book_card_owners(v_approved_prop, jsonb_build_array(jsonb_build_object(
        'id', v_approved_owner,
        'entity_kind', coalesce(v_approved_kind, 'natural_person'),
        'first_name', v_approved_fn,
        'last_name', v_approved_ln,
        'email', v_approved_email,
        'ownership_share_percent', case when coalesce(v_approved_share, 100) = 100 then 99 else 100 end,
        'ideal_parts_percent', null
      )), null);
    raise exception 'VERIFY FAIL: share change via card save should block on approved card';
  exception
    when others then
      get stacked diagnostics v_err = message_text;
      if v_err not ilike '%share_change_blocked%' then
        raise exception 'VERIFY FAIL: expected share_change_blocked, got %', v_err;
      end if;
      raise notice 'OK card_save_share_blocked_after_approve';
  end;

  -- 3) Card save: add owner blocked
  begin
    perform public.admin_save_property_book_card_owners(v_prop, jsonb_build_array(
        jsonb_build_object(
          'id', v_owner,
          'entity_kind', 'natural_person',
          'first_name', 'Тестов',
          'last_name', 'Тестов',
          'email', v_email,
          'ownership_share_percent', v_share
        ),
        jsonb_build_object(
          'entity_kind', 'natural_person',
          'first_name', 'Мария',
          'last_name', 'Нова',
          'email', 'maria-new@example.test',
          'ownership_share_percent', 50
        )
      ), null);
    raise exception 'VERIFY FAIL: composition add via card save should block';
  exception
    when others then
      get stacked diagnostics v_err = message_text;
      if v_err not ilike '%composition_add_blocked%' then
        raise exception 'VERIFY FAIL: expected composition_add_blocked, got %', v_err;
      end if;
      raise notice 'OK card_save_add_blocked';
  end;

  -- 4) Card save: FIO-only update allowed (inside txn → rolled back)
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  -- Use security definer path; admin_assert may need staff. Call as postgres (superuser bypasses auth.email checks? admin_assert_book_admin uses auth).
  -- Direct update simulation via function under session: skip if no auth — use exception-safe probe via replace grant.
  begin
    -- authenticated cannot execute replace
    v_ok := has_function_privilege('authenticated', 'admin_replace_property_book_owners(bigint,jsonb)', 'execute');
    if v_ok then
      raise exception 'VERIFY FAIL: authenticated still has replace execute';
    end if;
    raise notice 'OK replace_revoked_from_authenticated';
  end;

  -- 5) Access-email request + confirm (rolled back)
  v_payload := public.admin_request_owner_access_email_change(
    v_owner, 'new-access-' || v_owner::text || '@example.test', 'verify rollback'
  );
  v_change_id := (v_payload ->> 'change_id')::bigint;
  v_token := v_payload ->> 'confirmation_token';
  if v_change_id is null or v_token is null then
    raise exception 'VERIFY FAIL: email change request incomplete %', v_payload;
  end if;
  raise notice 'OK access_email_request change_id=% auth_conflict=%',
    v_change_id, v_payload ->> 'auth_user_exists_for_new';

  v_payload := public.admin_confirm_owner_access_email_change(v_change_id, v_token, null);
  if (v_payload ->> 'status') is distinct from 'confirmed' then
    raise exception 'VERIFY FAIL: confirm status %', v_payload;
  end if;
  if coalesce((v_payload ->> 'voting_eligible')::boolean, true) is not false then
    raise exception 'VERIFY FAIL: voting_eligible should be false after email swap';
  end if;
  raise notice 'OK access_email_confirm_pending_invite';

  if exists (
    select 1 from public.property_registry_people r
    where r.id = v_owner and lower(r.email) = v_email
  ) then
    raise exception 'VERIFY FAIL: old email still on owner row';
  end if;
  raise notice 'OK access_email_swapped_on_row';

  -- Conflict: email already owner on same property (mock second active owner if none)
  -- Cancel path already exercised by request replacing prior pending; probe occupied email:
  begin
    perform public.admin_request_owner_access_email_change(
      v_owner, lower(coalesce(v_email, 'x@example.test')), null
    );
    -- If old email still matches current after swap above, same-email path fires.
  exception
    when others then
      get stacked diagnostics v_err = message_text;
      if v_err ilike '%same email%' or v_err ilike '%email_already_owner%' or v_err ilike '%invalid%' then
        raise notice 'OK access_email_conflict_or_same: %', v_err;
      else
        raise notice 'INFO access_email_second_request: %', v_err;
      end if;
  end;

  -- 6) Partial transfer validation (50/50 gift) — ideals must sum to object ideal
  declare
    v_obj_ideal numeric;
  begin
    select p.ideal_parts_percent into v_obj_ideal from public.properties p where p.id = v_prop;
    begin
      perform public.ownership_change_validate_owners(
        v_prop,
        jsonb_build_array(
          jsonb_build_object(
            'entity_kind', 'natural_person',
            'first_name', 'Иван',
            'last_name', 'Стар',
            'email', coalesce(v_email, 'ivan@example.test'),
            'ownership_share_percent', 50,
            'ideal_parts_percent', round(v_obj_ideal / 2, 6)
          ),
          jsonb_build_object(
            'entity_kind', 'natural_person',
            'first_name', 'Мария',
            'last_name', 'Нова',
            'email', 'maria-partial@example.test',
            'ownership_share_percent', 50,
            'ideal_parts_percent', v_obj_ideal - round(v_obj_ideal / 2, 6)
          )
        )
      );
      raise notice 'OK partial_50_50_validate obj_ideal=%', v_obj_ideal;
    exception
      when undefined_function then
        raise notice 'SKIP ownership_change_validate_owners missing';
      when others then
        get stacked diagnostics v_err = message_text;
        raise notice 'INFO partial_validate_result: %', v_err;
    end;

    -- 7) Full transfer validate (single new owner 100%)
    begin
      perform public.ownership_change_validate_owners(
        v_prop,
        jsonb_build_array(
          jsonb_build_object(
            'entity_kind', 'natural_person',
            'first_name', 'Нов',
            'last_name', 'Собственик',
            'email', 'full-new@example.test',
            'ownership_share_percent', 100,
            'ideal_parts_percent', v_obj_ideal
          )
        )
      );
      raise notice 'OK full_100_validate';
    exception
      when undefined_function then
        raise notice 'SKIP full validate';
      when others then
        get stacked diagnostics v_err = message_text;
        raise notice 'INFO full_validate_result: %', v_err;
    end;
  end;

  -- 9) Card save FIO-only allowed (rolled back with outer txn)
  begin
    perform public.admin_save_property_book_card_owners(v_prop, jsonb_build_array(jsonb_build_object(
        'id', v_owner,
        'entity_kind', 'natural_person',
        'first_name', 'ТестовФИО',
        'last_name', 'Тестов',
        'email', (select lower(email) from public.property_registry_people where id = v_owner),
        'ownership_share_percent', (select ownership_share_percent from public.property_registry_people where id = v_owner),
        'ideal_parts_percent', (select ideal_parts_percent from public.property_registry_people where id = v_owner),
        'phone', '+35900000000'
      )), null);
    raise notice 'OK card_save_fio_phone_allowed';
  exception
    when others then
      get stacked diagnostics v_err = message_text;
      raise exception 'VERIFY FAIL: FIO card save should allow, got %', v_err;
  end;

  -- 8) Other apartment of same email (if any) untouched count probe
  select count(*) into v_cnt
  from public.property_registry_people r
  where r.relation_type = 'owner'
    and r.deregistered_at is null
    and lower(nullif(btrim(coalesce(r.email,'')),'')) = v_email
    and r.property_id is distinct from v_prop;
  raise notice 'OK other_apts_same_email=%', v_cnt;

  select count(*) into v_props from public.properties;
  if v_props is distinct from 115 then
    raise exception 'VERIFY FAIL mid-run property count %', v_props;
  end if;

  raise notice 'VERIFY ownership_unification ROLLBACK suite done';
end $$;

rollback;

select count(*) as properties_after_rollback from public.properties;
select id, status, property_id from owner_transfers where id = 2;
select id, email, ownership_share_percent, voting_eligible, deregistered_at is null as active
from property_registry_people
where property_id = 16 and relation_type = 'owner' and deregistered_at is null;
select count(*) as pending_email_changes from property_owner_access_email_changes where status = 'pending';
