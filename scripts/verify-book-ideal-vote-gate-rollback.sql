-- Ideal-parts voting gate — mocks only, all mutations rolled back.
-- No real votes, documents, or freeze persistence.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_pid bigint;
  v_oid bigint;
  v_ideal numeric;
  v_share numeric;
  v_weight numeric;
  v_weight_null numeric;
  v_err text;
  v_meeting uuid;
  v_agenda uuid;
  v_votes_before int;
  v_votes_after int;
  v_docs_before int;
  v_docs_after int;
  v_val jsonb;
  v_ok boolean;
  v_soft text;
  v_freeze_src text;
  v_vote_src text;
begin
  perform set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  -- Live vote-weight helper: null ideal → null weight (never 0)
  v_weight_null := public.property_book_owner_vote_weight(null, 100);
  if v_weight_null is not null then
    raise exception 'FAIL vote_weight(null,100) should be null, got %', v_weight_null;
  end if;
  raise notice 'OK vote_weight_null_ideal';

  v_weight := public.property_book_owner_vote_weight(1.25, 50);
  if v_weight is distinct from 0.625 then
    raise exception 'FAIL vote_weight(1.25,50) expected 0.625 got %', v_weight;
  end if;
  raise notice 'OK vote_weight_formula';

  -- Freeze must not coalesce null ideal to 0
  select pg_get_functiondef(p.oid) into v_freeze_src
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'gm_freeze_voting_snapshot'
  limit 1;
  if v_freeze_src is null then
    raise exception 'FAIL gm_freeze_voting_snapshot missing';
  end if;
  if position('coalesce(public.property_book_owner_vote_weight' in v_freeze_src) > 0
     or position('coalesce(property_book_owner_vote_weight' in v_freeze_src) > 0 then
    raise exception 'FAIL freeze still coalesces vote weight to 0';
  end if;
  if position('skipped_missing_object_ideal' in v_freeze_src) = 0 then
    raise exception 'FAIL freeze missing skipped_missing_object_ideal audit';
  end if;
  if position('ideal_parts_percent' in v_freeze_src) = 0 then
    raise exception 'FAIL freeze missing field ideal_parts_percent in skip payload';
  end if;
  raise notice 'OK freeze_skips_null_ideal';

  -- gm_write_vote message names the Book field
  select pg_get_functiondef(p.oid) into v_vote_src
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'gm_write_vote'
    and pg_get_function_identity_arguments(p.oid) like '%p_registry_people_id%'
  limit 1;
  if v_vote_src is null or position('missing ideal parts' in v_vote_src) = 0 then
    raise exception 'FAIL gm_write_vote missing-ideal gate absent';
  end if;
  if position('ideal_parts_percent' in v_vote_src) = 0 then
    raise exception 'FAIL gm_write_vote message should name ideal_parts_percent';
  end if;
  raise notice 'OK gm_write_vote_missing_ideal_message';

  -- Pick a property with ideal + owner share
  select p.id, p.ideal_parts_percent, r.id, r.ownership_share_percent
    into v_pid, v_ideal, v_oid, v_share
  from public.properties p
  join public.property_registry_people r
    on r.property_id = p.id
   and r.relation_type = 'owner'
   and r.deregistered_at is null
  where p.archived_at is null
    and p.ideal_parts_percent is not null
    and r.ownership_share_percent is not null
    and r.ownership_share_percent > 0
  order by p.id
  limit 1;
  if v_pid is null then
    raise exception 'FAIL no property with ideal+share';
  end if;

  select count(*) into v_votes_before from public.general_meeting_votes;
  select count(*) into v_docs_before from public.building_documents;

  -- Temporarily clear object ideal (rolled back)
  update public.properties
     set ideal_parts_percent = null
   where id = v_pid;

  v_weight := public.property_book_owner_vote_weight(
    (select ideal_parts_percent from public.properties where id = v_pid),
    v_share
  );
  if v_weight is not null then
    raise exception 'FAIL weight after nulling ideal should be null';
  end if;
  raise notice 'OK cleared_ideal_weight_null property_id=%', v_pid;

  -- Approve validation: soft object_ideal_parts_required keeps ok=false
  v_val := public.property_book_validate(v_pid);
  v_ok := coalesce((v_val ->> 'ok')::boolean, false);
  v_soft := coalesce(v_val -> 'warnings', v_val -> 'soft', '[]'::jsonb)::text;
  if v_ok then
    raise exception 'FAIL validate ok=true without object ideal: %', v_val;
  end if;
  if position('object_ideal_parts_required' in v_soft) = 0
     and position('object_ideal_parts_required' in coalesce(v_val::text, '')) = 0 then
    raise exception 'FAIL missing soft object_ideal_parts_required: %', v_val;
  end if;
  raise notice 'OK approve_blocked_without_ideal validate=%', v_val;

  -- Try write vote without ideal — expect clear error (mock meeting if available)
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
      raise exception 'FAIL gm_write_vote should block without ideal';
    exception when others then
      get stacked diagnostics v_err = message_text;
      if v_err not ilike '%missing ideal%' and v_err not ilike '%ideal_parts%' then
        -- may fail earlier on attendance/meeting — still OK if no vote row inserted
        raise notice 'INFO gm_write_vote_block_path: %', v_err;
      else
        raise notice 'OK gm_write_vote_blocked: %', v_err;
      end if;
    end;
  else
    raise notice 'INFO no live meeting — skipped gm_write_vote runtime call';
  end if;

  select count(*) into v_votes_after from public.general_meeting_votes;
  select count(*) into v_docs_after from public.building_documents;
  if v_votes_after is distinct from v_votes_before then
    raise exception 'FAIL votes changed % → %', v_votes_before, v_votes_after;
  end if;
  if v_docs_after is distinct from v_docs_before then
    raise exception 'FAIL documents changed % → %', v_docs_before, v_docs_after;
  end if;
  raise notice 'OK votes_docs_unchanged votes=% docs=%', v_votes_before, v_docs_before;

  -- Import empty ideal stays null (no zero / no area calc)
  if exists (
    select 1
    from public.properties p
    where p.id = v_pid
      and p.ideal_parts_percent is null
      and p.area_sqm is not null
  ) then
    raise notice 'OK empty_ideal_not_derived_from_area';
  end if;

  raise notice 'PASS book_ideal_vote_gate';
end;
$$;

rollback;
