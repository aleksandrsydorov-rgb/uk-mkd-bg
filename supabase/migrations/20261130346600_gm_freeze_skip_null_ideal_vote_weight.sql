-- Voting freeze: do not coerce missing object ideal / vote weight to 0.
-- Apartments without computable vote weight are excluded from the roster (voting blocked).
-- Audit lists skipped properties and Book field ideal_parts_percent.
-- gm_write_vote already blocks missing ideal; clarify exception text only.
-- No change to already stored votes/documents.

begin;

create or replace function public.gm_freeze_voting_snapshot(p_meeting_id uuid)
returns public.meeting_voting_snapshots
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_hash text;
  v_notice_hash text;
  v_snap public.meeting_voting_snapshots%rowtype;
  v_total numeric := 0;
  v_objects integer := 0;
  v_parties integer := 0;
  v_dominant boolean := false;
  v_skipped jsonb := '[]'::jsonb;
begin
  if v_email is null then
    raise exception 'gm_freeze_voting_snapshot: not authenticated' using errcode = '28000';
  end if;
  if not public.can_manage_building_governance() then
    raise exception 'gm_freeze_voting_snapshot: not allowed' using errcode = '42501';
  end if;
  if exists (select 1 from public.meeting_voting_snapshots as s where s.meeting_id = p_meeting_id) then
    raise exception 'gm_freeze_voting_snapshot: already frozen' using errcode = 'P0001';
  end if;

  v_hash := public.gm_book_roster_hash();

  select s.roster_hash into v_notice_hash
  from public.meeting_notice_snapshots as s
  where s.meeting_id = p_meeting_id
  order by s.created_at desc
  limit 1;

  if v_notice_hash is not null and v_notice_hash is distinct from v_hash then
    perform public.gm_audit(p_meeting_id, 'OWNERSHIP_CHANGED_AFTER_INVITATION', jsonb_build_object(
      'notice_hash', v_notice_hash, 'voting_hash', v_hash
    ));
    raise exception 'gm_freeze_voting_snapshot: OWNERSHIP_CHANGED_AFTER_INVITATION'
      using errcode = 'P0001';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'property_id', p.id,
    'apartment_number', p.apartment_number,
    'reason', 'object_ideal_parts_required',
    'field', 'ideal_parts_percent'
  ) order by p.id), '[]'::jsonb)
    into v_skipped
  from public.properties as p
  where p.archived_at is null
    and exists (
      select 1
      from public.property_registry_people as r
      where r.property_id = p.id
        and r.relation_type = 'owner'
        and r.deregistered_at is null
        and nullif(btrim(coalesce(r.email, '')), '') is not null
    )
    and (
      p.ideal_parts_percent is null
      or not exists (
        select 1
        from public.property_registry_people as r2
        where r2.property_id = p.id
          and r2.relation_type = 'owner'
          and r2.deregistered_at is null
          and nullif(btrim(coalesce(r2.email, '')), '') is not null
          and public.property_book_owner_vote_weight(p.ideal_parts_percent, r2.ownership_share_percent) is not null
      )
    );

  insert into public.meeting_voting_snapshots (
    meeting_id, roster_hash, created_by_email
  ) values (
    p_meeting_id, v_hash, v_email
  )
  returning * into v_snap;

  insert into public.meeting_voting_snapshot_parties (
    snapshot_id, property_id, registry_people_id, apartment_number,
    party_email, party_name, ideal_parts_percent, ownership_share_percent,
    relation_type, representable_right_key
  )
  select
    v_snap.id,
    p.id,
    r.id,
    p.apartment_number,
    r.email,
    nullif(btrim(concat_ws(' ', r.first_name, r.last_name, r.entity_name)), ''),
    public.property_book_owner_vote_weight(p.ideal_parts_percent, r.ownership_share_percent),
    r.ownership_share_percent,
    coalesce(r.relation_type, 'owner'),
    p.id::text || ':' || r.id::text
  from public.properties as p
  inner join public.property_registry_people as r
    on r.property_id = p.id
   and r.relation_type = 'owner'
   and r.deregistered_at is null
   and nullif(btrim(coalesce(r.email, '')), '') is not null
  where p.archived_at is null
    and public.property_book_owner_vote_weight(p.ideal_parts_percent, r.ownership_share_percent) is not null;

  select
    coalesce(sum(sp.ideal_parts_percent), 0),
    count(distinct sp.property_id)::integer,
    count(*)::integer,
    exists (
      select 1
      from public.meeting_voting_snapshot_parties as q
      where q.snapshot_id = v_snap.id
        and q.ideal_parts_percent > 51
    )
  into v_total, v_objects, v_parties, v_dominant
  from public.meeting_voting_snapshot_parties as sp
  where sp.snapshot_id = v_snap.id;

  update public.meeting_voting_snapshots as s
     set total_ideal_parts_percent = v_total,
         object_count = v_objects,
         party_count = v_parties,
         dominant_owner_over_51 = v_dominant
   where s.id = v_snap.id
  returning * into v_snap;

  update public.general_meetings as m
     set ownership_drift_alert = false,
         ownership_drift_detail = null,
         check_in_blocked_reason = null,
         updated_at = now()
   where m.id = p_meeting_id
     and coalesce(m.check_in_blocked_reason, '') = 'OWNERSHIP_CHANGED_AFTER_INVITATION';

  perform public.gm_audit(p_meeting_id, 'VOTING_SNAPSHOT_FROZEN', jsonb_build_object(
    'snapshot_id', v_snap.id,
    'dominant_owner_over_51', v_dominant,
    'skipped_missing_object_ideal', v_skipped,
    'skipped_count', jsonb_array_length(v_skipped)
  ));
  return v_snap;
end;
$fn$;

-- Clarify existing missing-ideal vote error (same gate, clearer field name).
do $patch$
declare
  v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc as p
  where p.proname = 'gm_write_vote'
    and pg_get_function_identity_arguments(p.oid) =
      'p_meeting_id uuid, p_agenda_item_id uuid, p_property_id bigint, p_vote text, p_source text, p_method text, p_registry_people_id bigint';
  if v_def is null then
    raise notice 'gm_write_vote(7-arg) not found — skip message patch';
    return;
  end if;
  if position('gm_write_vote: missing ideal parts' in v_def) = 0 then
    raise notice 'gm_write_vote missing-ideal text not found — skip';
    return;
  end if;
  -- Escape %% so RAISE does not treat % as a format placeholder.
  v_def := replace(
    v_def,
    'raise exception ''gm_write_vote: missing ideal parts'' using errcode = ''22023'';',
    'raise exception ''gm_write_vote: missing ideal parts — fill Book field ideal_parts_percent (object ideal parts %%)'' using errcode = ''22023'';'
  );
  execute v_def;
end;
$patch$;

commit;
