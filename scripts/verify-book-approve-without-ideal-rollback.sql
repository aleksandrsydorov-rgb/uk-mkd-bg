-- Approve without object ideal; vote weight / gm_write_vote still blocked.
-- All mutations rolled back. No real votes, invites, or ownership transfers.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_pid bigint;
  v_oid bigint;
  v_oid2 bigint;
  v_share numeric;
  v_share2 numeric;
  v_ideal_was numeric;
  v_approved_was timestamptz;
  v_version_was int;
  v_legacy_was boolean;
  v_res jsonb;
  v_get jsonb;
  v_blockers text;
  v_weight numeric;
  v_weight2 numeric;
  v_err text;
  v_meeting uuid;
  v_agenda uuid;
  v_votes_before int;
  v_votes_after int;
  v_docs_before int;
  v_docs_after int;
  v_hist_before int;
  v_hist_after int;
  v_apt_count int;
  v_legacy1 boolean;
  v_legacy12 boolean;
  v_access boolean;
  v_freeze_src text;
  v_vote_src text;
  v_approve_src text;
begin
  perform set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  select count(*) into v_apt_count
  from public.properties p
  where p.archived_at is null;
  raise notice 'INFO apartment_count=%', v_apt_count;

  select coalesce(bool_or(p.book_card_legacy_access), false) into v_legacy1
  from public.properties p
  where p.apartment_number::text in ('1', '01')
    and p.archived_at is null;
  select coalesce(bool_or(p.book_card_legacy_access), false) into v_legacy12
  from public.properties p
  where p.apartment_number::text in ('12', '012')
    and p.archived_at is null;
  raise notice 'INFO legacy_apt1=% apt12=%', v_legacy1, v_legacy12;

  -- Source checks: approve filters object_ideal; vote/freeze still gate
  select pg_get_functiondef(p.oid) into v_approve_src
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'admin_approve_property_book_card'
    and pg_get_function_identity_arguments(p.oid) like '%p_expected_version%'
  limit 1;
  if v_approve_src is null
     or position('object_ideal_parts_required' in v_approve_src) = 0 then
    raise exception 'FAIL approve must filter object_ideal_parts_required';
  end if;
  raise notice 'OK approve_filters_object_ideal';

  select pg_get_functiondef(p.oid) into v_freeze_src
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'gm_freeze_voting_snapshot'
  limit 1;
  if v_freeze_src is null
     or position('skipped_missing_object_ideal' in v_freeze_src) = 0 then
    raise exception 'FAIL freeze missing null-ideal skip';
  end if;
  if position('coalesce(public.property_book_owner_vote_weight' in v_freeze_src) > 0 then
    raise exception 'FAIL freeze coalesces null weight to 0';
  end if;
  raise notice 'OK freeze_skips_null_ideal';

  select pg_get_functiondef(p.oid) into v_vote_src
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'gm_write_vote'
    and pg_get_function_identity_arguments(p.oid) like '%p_registry_people_id%'
  limit 1;
  if v_vote_src is null or position('missing ideal parts' in v_vote_src) = 0 then
    raise exception 'FAIL gm_write_vote missing-ideal gate absent';
  end if;
  raise notice 'OK gm_write_vote_gate_present';

  if public.property_book_owner_vote_weight(null, 100) is not null then
    raise exception 'FAIL vote_weight(null,100) must be null';
  end if;
  if public.property_book_owner_vote_weight(1.25, 50) is distinct from 0.625 then
    raise exception 'FAIL vote_weight formula 1.25*50/100';
  end if;
  if public.property_book_owner_vote_weight(1.25, 40) is distinct from 0.5 then
    raise exception 'FAIL vote_weight formula 1.25*40/100';
  end if;
  raise notice 'OK vote_weight_formula_multi_owner';

  -- Pick unapproved card with complete owners but we will null ideal
  select p.id, p.ideal_parts_percent, p.book_card_approved_at,
         p.book_card_version, coalesce(p.book_card_legacy_access, false)
    into v_pid, v_ideal_was, v_approved_was, v_version_was, v_legacy_was
  from public.properties p
  where p.archived_at is null
    and p.book_card_approved_at is null
    and p.ownership_type in ('sole', 'shared')
    and exists (
      select 1 from public.property_registry_people r
      where r.property_id = p.id
        and r.relation_type = 'owner'
        and r.deregistered_at is null
        and nullif(btrim(coalesce(r.email, '')), '') is not null
        and r.ownership_share_percent is not null
    )
  order by case when p.ideal_parts_percent is not null then 0 else 1 end, p.id
  limit 1;

  if v_pid is null then
    raise exception 'FAIL no candidate unapproved property';
  end if;

  select r.id, r.ownership_share_percent
    into v_oid, v_share
  from public.property_registry_people r
  where r.property_id = v_pid
    and r.relation_type = 'owner'
    and r.deregistered_at is null
  order by r.id
  limit 1;

  select r.id, r.ownership_share_percent
    into v_oid2, v_share2
  from public.property_registry_people r
  where r.property_id = v_pid
    and r.relation_type = 'owner'
    and r.deregistered_at is null
    and r.id is distinct from v_oid
  order by r.id
  limit 1;

  select count(*) into v_votes_before from public.general_meeting_votes;
  select count(*) into v_docs_before from public.building_documents;
  select count(*) into v_hist_before
  from public.property_change_log
  where property_id = v_pid;

  -- Ensure other gates pass; clear object ideal only
  update public.properties
     set ideal_parts_percent = null,
         purpose = coalesce(nullif(btrim(purpose), ''), 'Жилое'),
         area_sqm = coalesce(nullif(area_sqm, 0), 50),
         ownership_type = coalesce(ownership_type, 'sole')
   where id = v_pid;

  -- Normalize owners for approve mock (rolled back): identity + shares sum 100
  update public.property_registry_people
     set voting_eligible = true,
         email = coalesce(nullif(btrim(email), ''), format('owner-mock-%s@e2e.local', id)),
         entity_kind = coalesce(entity_kind, 'natural_person'),
         first_name = coalesce(nullif(btrim(first_name), ''), 'Mock'),
         last_name = coalesce(nullif(btrim(last_name), ''), 'Owner')
   where property_id = v_pid
     and relation_type = 'owner'
     and deregistered_at is null;

  if (select ownership_type from public.properties where id = v_pid) = 'sole' then
    update public.property_registry_people
       set ownership_share_percent = 100
     where id = v_oid;
  else
    -- Equal split among active owners so sum = 100 (mock only)
    with own as (
      select id, row_number() over (order by id) as rn,
             count(*) over () as n
        from public.property_registry_people
       where property_id = v_pid
         and relation_type = 'owner'
         and deregistered_at is null
    )
    update public.property_registry_people r
       set ownership_share_percent = case
         when o.rn < o.n then round(100.0 / o.n, 6)
         else 100.0 - round(100.0 / o.n, 6) * (o.n - 1)
       end
      from own o
     where r.id = o.id;
  end if;

  select ownership_share_percent into v_share
  from public.property_registry_people where id = v_oid;
  if v_oid2 is not null then
    select ownership_share_percent into v_share2
    from public.property_registry_people where id = v_oid2;
  end if;

  v_get := public.admin_get_property_book(v_pid);
  v_blockers := coalesce(v_get -> 'approval_blockers', '[]'::jsonb)::text;
  if position('object_ideal_parts_required' in v_blockers) > 0 then
    raise exception 'FAIL approval_blockers still lists object_ideal: %', v_blockers;
  end if;
  if jsonb_array_length(coalesce(v_get -> 'approval_blockers', '[]'::jsonb)) > 0 then
    raise exception 'FAIL unexpected approval_blockers after normalize: %', v_blockers;
  end if;
  raise notice 'OK approval_blockers_exclude_ideal property_id=% blockers=%', v_pid, v_blockers;

  v_weight := public.property_book_owner_vote_weight(
    (select ideal_parts_percent from public.properties where id = v_pid),
    (select ownership_share_percent from public.property_registry_people where id = v_oid)
  );
  if v_weight is not null then
    raise exception 'FAIL weight must be null without ideal, got %', v_weight;
  end if;
  raise notice 'OK no_weight_without_ideal';

  -- Scenario 1: approve full card with empty ideal
  begin
    v_res := public.admin_approve_property_book_card(v_pid, v_version_was);
  exception when others then
    get stacked diagnostics v_err = message_text;
    raise exception 'FAIL approve_with_empty_ideal: %', v_err;
  end;
  if coalesce((v_res ->> 'ok')::boolean, false) is not true then
    raise exception 'FAIL approve response not ok: %', v_res;
  end if;
  if coalesce((v_res ->> 'object_ideal_deferred')::boolean, false) is not true then
    raise exception 'FAIL object_ideal_deferred missing: %', v_res;
  end if;
  if (select book_card_approved_at from public.properties where id = v_pid) is null then
    raise exception 'FAIL approved_at still null';
  end if;
  raise notice 'OK approve_with_empty_ideal res=%', v_res;

  -- Access ready may be true without ideal; vote weight still null
  select public.property_book_owner_row_access_ready(r.*)
    into v_access
  from public.property_registry_people r
  where r.id = v_oid;
  raise notice 'INFO access_ready_without_ideal=%', v_access;

  -- Scenario 2: direct RPC vote blocked
  begin
    select m.id into v_meeting
    from public.general_meetings m
    where m.status in ('published', 'in_progress')
       or m.operational_phase = 'in_progress'
    order by m.created_at desc nulls last
    limit 1;
  exception when undefined_table then
    v_meeting := null;
  end;

  if v_meeting is not null then
    select a.id into v_agenda
    from public.general_meeting_agenda_items a
    where a.meeting_id = v_meeting
    order by a.position nulls last
    limit 1;
    begin
      perform public.gm_write_vote(
        v_meeting, v_agenda, v_pid, 'for', 'admin', 'manual', v_oid
      );
      raise exception 'FAIL gm_write_vote should reject without ideal';
    exception when others then
      get stacked diagnostics v_err = message_text;
      if v_err ilike '%missing ideal%' or v_err ilike '%ideal_parts%' then
        raise notice 'OK gm_write_vote_rpc_blocked: %', v_err;
      else
        raise notice 'INFO gm_write_vote_blocked_earlier: %', v_err;
      end if;
    end;
  else
    raise notice 'INFO no live meeting — gm_write_vote runtime skipped; source gate verified';
  end if;

  -- Scenario 3: set ideal after approve — no re-approve; weights compute
  update public.properties
     set ideal_parts_percent = 1.25
   where id = v_pid;

  if (select book_card_approved_at from public.properties where id = v_pid) is null then
    raise exception 'FAIL approval cleared after ideal fill';
  end if;

  v_weight := public.property_book_owner_vote_weight(
    1.25,
    (select ownership_share_percent from public.property_registry_people where id = v_oid)
  );
  if v_weight is null then
    raise exception 'FAIL weight after ideal fill is null';
  end if;
  raise notice 'OK weight_after_ideal_fill owner1=% weight=%', v_oid, v_weight;

  if v_oid2 is not null and v_share2 is not null then
    v_weight2 := public.property_book_owner_vote_weight(1.25, v_share2);
    raise notice 'OK weight_multi_owner owner2=% share=% weight=%', v_oid2, v_share2, v_weight2;
  else
    -- Synthetic second share check (formula only)
    v_weight2 := public.property_book_owner_vote_weight(1.25, 40);
    if v_weight2 is distinct from 0.5 then
      raise exception 'FAIL multi-owner formula';
    end if;
    raise notice 'OK weight_multi_owner_formula_only';
  end if;

  -- Scenario 4: re-approve must fail
  begin
    perform public.admin_approve_property_book_card(
      v_pid,
      (select book_card_version from public.properties where id = v_pid)
    );
    raise exception 'FAIL re-approve should raise already_approved';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not ilike '%already_approved%' then
      raise exception 'FAIL re-approve unexpected: %', v_err;
    end if;
    raise notice 'OK reapprove_blocked: %', v_err;
  end;

  select count(*) into v_votes_after from public.general_meeting_votes;
  select count(*) into v_docs_after from public.building_documents;
  select count(*) into v_hist_after
  from public.property_change_log
  where property_id = v_pid;

  if v_votes_after is distinct from v_votes_before then
    raise exception 'FAIL votes changed';
  end if;
  if v_docs_after is distinct from v_docs_before then
    raise exception 'FAIL documents changed';
  end if;
  if v_hist_after < v_hist_before then
    raise exception 'FAIL history shrunk';
  end if;
  raise notice 'OK votes_docs_intact hist %→% (approve event in txn)', v_hist_before, v_hist_after;

  raise notice 'PASS book_approve_without_ideal';
end;
$$;

rollback;
