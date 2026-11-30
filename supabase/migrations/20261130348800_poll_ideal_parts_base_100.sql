-- Polls: building base is always 100% ideal parts.
-- Ballot weight = apartment ideal_parts × ownership_share ÷ 100.
-- Missing apartment ideal parts ⇒ weight 0 (not tallied); recorded with exclusion_reason.
-- Does not change Meetings / GM quorum math.

begin;

alter table public.poll_votes
  add column if not exists exclusion_reason text;

alter table public.poll_vote_history
  add column if not exists exclusion_reason text;

comment on column public.poll_votes.exclusion_reason is
  'Null when weight counts; otherwise why this ballot is excluded from the result.';
comment on column public.poll_vote_history.exclusion_reason is
  'Null when weight counts; otherwise why this ballot is excluded from the result.';

-- Building denominator for polls is the full complex (100%), even when some
-- apartments have no ideal parts recorded.
create or replace function public.poll_building_total_weight()
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select 100::numeric;
$$;

revoke all on function public.poll_building_total_weight() from public;
revoke all on function public.poll_building_total_weight() from anon;
revoke all on function public.poll_building_total_weight() from authenticated;

-- Return type expands with exclusion_reason — must drop first.
drop function if exists public.owner_voting_parties(text);

-- Parties for the caller: include zero-weight rows so the UI can explain exclusion.
create or replace function public.owner_voting_parties(p_email text default null)
returns table (
  registry_people_id bigint,
  property_id bigint,
  ideal_parts_percent numeric,
  exclusion_reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_email text := lower(btrim(coalesce(p_email, auth.email(), '')));
begin
  if v_email = '' then
    return;
  end if;

  return query
  select
    r.id::bigint,
    r.property_id::bigint,
    coalesce(
      public.property_book_owner_vote_weight(
        p.ideal_parts_percent,
        r.ownership_share_percent
      ),
      0
    )::numeric as ideal_parts_percent,
    case
      when p.ideal_parts_percent is null or p.ideal_parts_percent <= 0 then
        'missing_apartment_ideal_parts'
      when r.ownership_share_percent is null or r.ownership_share_percent <= 0 then
        'missing_ownership_share'
      when coalesce(
        public.property_book_owner_vote_weight(
          p.ideal_parts_percent,
          r.ownership_share_percent
        ),
        0
      ) <= 0 then
        'zero_vote_weight'
      else null
    end::text as exclusion_reason
  from public.property_registry_people as r
  join public.properties as p on p.id = r.property_id
  where r.relation_type = 'owner'
    and r.deregistered_at is null
    and coalesce(r.voting_eligible, true) is true
    and coalesce(r.admin_status, 'active') = 'active'
    and lower(btrim(coalesce(r.email, ''))) = v_email;

  -- Legacy sole-owner email on properties (no Book owner row for this email).
  return query
  select
    null::bigint,
    p.id::bigint,
    case
      when p.ideal_parts_percent is null or p.ideal_parts_percent <= 0 then 0::numeric
      else p.ideal_parts_percent::numeric
    end as ideal_parts_percent,
    case
      when p.ideal_parts_percent is null or p.ideal_parts_percent <= 0 then
        'missing_apartment_ideal_parts'
      else null
    end::text as exclusion_reason
  from public.properties as p
  where lower(btrim(coalesce(p.owner_email, ''))) = v_email
    and not exists (
      select 1
      from public.property_registry_people as r
      where r.property_id = p.id
        and r.relation_type = 'owner'
        and r.deregistered_at is null
        and lower(btrim(coalesce(r.email, ''))) = v_email
    );
end;
$fn$;

revoke all on function public.owner_voting_parties(text) from public, anon;
grant execute on function public.owner_voting_parties(text) to authenticated;

create or replace function public.cast_poll_vote(p_poll_id bigint, p_option_id bigint)
returns table (
  poll_id bigint,
  status text,
  result text,
  result_option_id bigint,
  winner_option_id bigint,
  winner_weight numeric,
  total_building_weight numeric,
  accepted boolean
)
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text;
  poll_rec public.polls%rowtype;
  v_party_count integer;
  v_total numeric;
  v_winner_id bigint;
  v_winner_weight numeric;
  v_accepted boolean;
begin
  v_email := auth.email();
  if v_email is null or btrim(v_email) = '' then
    raise exception 'cast_poll_vote: authentication required'
      using errcode = '42501';
  end if;

  select count(*)::integer into v_party_count
  from public.owner_voting_parties(v_email);
  if coalesce(v_party_count, 0) = 0 then
    raise exception 'cast_poll_vote: only an apartment owner may vote'
      using errcode = '42501';
  end if;

  select * into poll_rec
  from public.polls as pl
  where pl.id = p_poll_id
  for update;

  if not found then
    raise exception 'cast_poll_vote: poll not found' using errcode = '42501';
  end if;
  if poll_rec.status is distinct from 'открыт' then
    raise exception 'cast_poll_vote: poll is not open' using errcode = '42501';
  end if;
  if poll_rec.result is not distinct from 'принято' then
    raise exception 'cast_poll_vote: poll already accepted' using errcode = '42501';
  end if;
  if poll_rec.voting_starts is not null and poll_rec.voting_starts > current_date then
    raise exception 'cast_poll_vote: voting has not started' using errcode = '42501';
  end if;
  if poll_rec.deadline is not null and poll_rec.deadline < current_date then
    raise exception 'cast_poll_vote: voting deadline has passed' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.poll_options as o
    where o.id = p_option_id and o.poll_id = p_poll_id
  ) then
    raise exception 'cast_poll_vote: option does not belong to this poll'
      using errcode = '42501';
  end if;

  if exists (
    select 1
    from public.poll_votes as v
    join public.owner_voting_parties(v_email) as op
      on (
        (op.registry_people_id is not null and v.registry_people_id = op.registry_people_id)
        or (op.registry_people_id is null and v.registry_people_id is null
            and v.property_id = op.property_id)
      )
    where v.poll_id = p_poll_id
  ) then
    raise exception 'You have already voted in this poll.';
  end if;

  begin
    insert into public.poll_votes (
      poll_id, option_id, property_id, registry_people_id, weight, exclusion_reason
    )
    select
      p_poll_id,
      p_option_id,
      op.property_id,
      op.registry_people_id,
      coalesce(op.ideal_parts_percent, 0),
      op.exclusion_reason
    from public.owner_voting_parties(v_email) as op;
  exception
    when unique_violation then
      raise exception 'You have already voted in this poll.';
  end;

  insert into public.poll_vote_history (
    poll_id, option_id, property_id, registry_people_id, weight, exclusion_reason
  )
  select
    p_poll_id,
    p_option_id,
    op.property_id,
    op.registry_people_id,
    coalesce(op.ideal_parts_percent, 0),
    op.exclusion_reason
  from public.owner_voting_parties(v_email) as op;

  v_total := public.poll_building_total_weight();

  -- Only positive weights contribute to the option total.
  select o.id, coalesce(sum(case when v.weight > 0 then v.weight else 0 end), 0)
    into v_winner_id, v_winner_weight
  from public.poll_options as o
  left join public.poll_votes as v
    on v.option_id = o.id and v.poll_id = o.poll_id
  where o.poll_id = p_poll_id
  group by o.id, o.sort_order
  order by coalesce(sum(case when v.weight > 0 then v.weight else 0 end), 0) desc,
           o.sort_order asc, o.id asc
  limit 1;

  v_accepted :=
    v_total is not null
    and v_total > 0
    and v_winner_id is not null
    and (v_winner_weight / v_total) >= 0.51;

  if v_accepted then
    update public.polls
       set status = 'закрыт',
           result = 'принято',
           result_option_id = v_winner_id
     where id = p_poll_id;
  end if;

  return query
  select
    pl.id,
    pl.status,
    pl.result,
    pl.result_option_id,
    v_winner_id,
    coalesce(v_winner_weight, 0),
    coalesce(v_total, 0),
    v_accepted
  from public.polls as pl
  where pl.id = p_poll_id;
end;
$fn$;

revoke all on function public.cast_poll_vote(bigint, bigint) from public;
revoke execute on function public.cast_poll_vote(bigint, bigint) from anon;
grant execute on function public.cast_poll_vote(bigint, bigint) to authenticated;

create or replace function public.get_poll_tallies()
returns table (
  poll_id bigint,
  option_id bigint,
  option_weight numeric,
  apartment_count integer,
  total_building_weight numeric,
  percentage numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_total numeric;
begin
  if not (public.is_owner() or public.has_staff_role('администрация')) then
    raise exception 'get_poll_tallies: owner or administration required'
      using errcode = '42501';
  end if;

  v_total := public.poll_building_total_weight();

  return query
  select
    o.poll_id,
    o.id,
    coalesce(sum(case when v.weight > 0 then v.weight else 0 end), 0)::numeric,
    count(distinct case when v.weight > 0 then v.property_id end)::integer,
    coalesce(v_total, 0),
    (
      case
        when coalesce(v_total, 0) > 0 then
          (coalesce(sum(case when v.weight > 0 then v.weight else 0 end), 0) / v_total) * 100
        else 0
      end
    )::numeric
  from public.poll_options as o
  left join public.poll_votes as v
    on v.option_id = o.id and v.poll_id = o.poll_id
  group by o.poll_id, o.id;
end;
$fn$;

revoke all on function public.get_poll_tallies() from public;
revoke execute on function public.get_poll_tallies() from anon;
grant execute on function public.get_poll_tallies() to authenticated;

create or replace function public.set_poll_lifecycle(p_poll_id bigint, p_close boolean)
returns public.polls
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  poll_rec public.polls%rowtype;
  v_total numeric;
  v_winner_id bigint;
  v_winner_weight numeric;
  v_accepted boolean;
begin
  if not public.has_staff_role('администрация') then
    raise exception 'set_poll_lifecycle: administration required'
      using errcode = '42501';
  end if;

  select * into poll_rec from public.polls where id = p_poll_id for update;
  if not found then
    raise exception 'set_poll_lifecycle: poll not found' using errcode = '42501';
  end if;

  if p_close is not true then
    update public.polls
       set status = 'открыт',
           result = 'идёт',
           result_option_id = null
     where id = p_poll_id
     returning * into poll_rec;
    return poll_rec;
  end if;

  v_total := public.poll_building_total_weight();

  select o.id, coalesce(sum(case when v.weight > 0 then v.weight else 0 end), 0)
    into v_winner_id, v_winner_weight
  from public.poll_options as o
  left join public.poll_votes as v
    on v.option_id = o.id and v.poll_id = o.poll_id
  where o.poll_id = p_poll_id
  group by o.id, o.sort_order
  order by coalesce(sum(case when v.weight > 0 then v.weight else 0 end), 0) desc,
           o.sort_order asc, o.id asc
  limit 1;

  v_accepted :=
    v_total is not null
    and v_total > 0
    and v_winner_id is not null
    and (v_winner_weight / v_total) >= 0.51;

  update public.polls
     set status = 'закрыт',
         result = case when v_accepted then 'принято' else 'не принято' end,
         result_option_id = case when v_accepted then v_winner_id else null end
   where id = p_poll_id
   returning * into poll_rec;

  return poll_rec;
end;
$fn$;

revoke all on function public.set_poll_lifecycle(bigint, boolean) from public;
revoke execute on function public.set_poll_lifecycle(bigint, boolean) from anon;
grant execute on function public.set_poll_lifecycle(bigint, boolean) to authenticated;

-- Owner preview: total countable weight + exclusion flags for UI copy.
create or replace function public.owner_poll_ballot_preview()
returns table (
  property_id bigint,
  registry_people_id bigint,
  vote_weight numeric,
  exclusion_reason text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    op.property_id,
    op.registry_people_id,
    coalesce(op.ideal_parts_percent, 0)::numeric,
    op.exclusion_reason
  from public.owner_voting_parties(auth.email()) as op;
$$;

revoke all on function public.owner_poll_ballot_preview() from public, anon;
grant execute on function public.owner_poll_ballot_preview() to authenticated;

commit;
