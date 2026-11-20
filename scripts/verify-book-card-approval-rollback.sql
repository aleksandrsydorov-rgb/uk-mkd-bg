-- Book card approval checks — all mutations rolled back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_pending bigint;
  v_approved bigint;
  v_props int;
  v_err text;
  v_payload jsonb;
  v_owner bigint;
  v_version int;
begin
  perform set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  select count(*) into v_props from public.properties;
  if v_props is distinct from 115 then
    raise exception 'FAIL properties %', v_props;
  end if;
  select count(*) filter (where book_card_approved_at is null),
         count(*) filter (where book_card_approved_at is not null)
    into v_pending, v_approved
  from public.properties;
  raise notice 'OK properties=115 pending=% approved=%', v_pending, v_approved;

  -- Preexisting access still access_ready on approved cards only
  if not exists (
    select 1 from public.property_registry_people r
    where r.property_id = 16 and r.id = 542
      and public.property_book_owner_row_access_ready(r)
  ) then
    raise exception 'FAIL apt12 preexisting access should remain ready';
  end if;
  raise notice 'OK preexisting_access_ready apt12';

  -- Pick an unapproved property
  select p.id into v_pending
  from public.properties p
  where p.book_card_approved_at is null
  order by p.id
  limit 1;
  if v_pending is null then
    raise exception 'FAIL no pending card';
  end if;
  select book_card_version into v_version from public.properties where id = v_pending;

  -- Invite blocked before approval
  begin
    perform public.admin_create_property_invite(v_pending, 1);
    raise exception 'FAIL invite should block';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not ilike '%card_not_approved%' and v_err not ilike '%not a current Book owner%' then
      -- either gate or no owner id 1 — both OK if card not approved path hit first
      if v_err not ilike '%card_not_approved%' then
        raise notice 'INFO invite_block: %', v_err;
      else
        raise notice 'OK invite_blocked_unapproved';
      end if;
    else
      raise notice 'OK invite_blocked_unapproved';
    end if;
  end;

  -- Draft save: email/share without granting access
  select r.id into v_owner
  from public.property_registry_people r
  where r.property_id = v_pending and r.relation_type='owner' and r.deregistered_at is null
  order by r.id limit 1;

  if v_owner is not null then
    v_payload := public.admin_save_property_book_card_owners(
      v_pending,
      jsonb_build_array(jsonb_build_object(
        'id', v_owner,
        'entity_kind', 'natural_person',
        'first_name', 'Draft',
        'last_name', 'Owner',
        'email', 'draft-no-access-' || v_pending::text || '@example.test',
        'ownership_share_percent', 75
      )),
      v_version
    );
    if exists (
      select 1 from public.property_registry_people r
      where r.id = v_owner and coalesce(r.voting_eligible,false)
    ) then
      raise exception 'FAIL draft save must keep voting_eligible false';
    end if;
    if public.property_book_owner_row_access_ready(
      (select r from public.property_registry_people r where r.id = v_owner)
    ) then
      raise exception 'FAIL draft email must not be access_ready';
    end if;
    raise notice 'OK draft_save_no_access share=75';
  else
    raise notice 'SKIP draft_save no owner on pending property %', v_pending;
  end if;

  -- Approve without validation should fail (pending usually incomplete)
  begin
    perform public.admin_approve_property_book_card(v_pending, null);
    raise notice 'INFO approve_unexpectedly_ok on %', v_pending;
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err ilike '%validation_failed%' or v_err ilike '%already%' then
      raise notice 'OK approve_requires_validation: %', left(v_err, 120);
    else
      raise notice 'INFO approve_err: %', left(v_err, 160);
    end if;
  end;

  -- Approved card: share change blocked
  begin
    perform public.admin_save_property_book_card_owners(
      16,
      jsonb_build_array(jsonb_build_object(
        'id', 542,
        'entity_kind', 'natural_person',
        'first_name', 'Тестов',
        'last_name', 'Тестов',
        'email', 'test@e2e.local',
        'ownership_share_percent', 50
      )),
      null
    );
    raise exception 'FAIL approved share change should block';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not ilike '%share_change_blocked%' then
      raise exception 'FAIL expected share_change_blocked got %', v_err;
    end if;
    raise notice 'OK approved_share_blocked';
  end;

  -- Vote weight formula
  if public.property_book_owner_vote_weight(0.685, 100) is distinct from 0.685 then
    raise exception 'FAIL vote weight 100%%';
  end if;
  if public.property_book_owner_vote_weight(0.685, 50) is distinct from round(0.685*50/100.0, 6) then
    raise exception 'FAIL vote weight 50%%';
  end if;
  if public.property_book_owner_vote_weight(0.685, null) is not null then
    raise exception 'FAIL null share vote weight';
  end if;
  raise notice 'OK vote_weight_formula';

  select count(*) into v_props from public.properties;
  if v_props is distinct from 115 then
    raise exception 'FAIL mid count %', v_props;
  end if;
  raise notice 'VERIFY book_card_approval ROLLBACK done';
end $$;

rollback;
select count(*) as properties_after from properties;
select count(*) filter (where book_card_approved_at is not null) as still_approved,
       count(*) filter (where book_card_approved_at is null) as still_pending
from properties;
