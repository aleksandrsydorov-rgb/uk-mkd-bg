-- Polls: one ballot per apartment. Multi-apartment owners vote each property separately.

begin;

drop function if exists public.cast_poll_vote(bigint, bigint);

create or replace function public.cast_poll_vote(
  p_poll_id bigint,
  p_option_id bigint,
  p_property_id bigint
)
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

  if p_property_id is null then
    raise exception 'cast_poll_vote: property required'
      using errcode = '22023';
  end if;

  if not public.owns_property(p_property_id) then
    raise exception 'cast_poll_vote: not your property'
      using errcode = '42501';
  end if;

  select count(*)::integer into v_party_count
  from public.owner_voting_parties(v_email) as op
  where op.property_id = p_property_id;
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
      using errcode = '22023';
  end if;

  -- Already voted for THIS apartment only (other apartments stay independent).
  if exists (
    select 1
    from public.poll_votes as v
    join public.owner_voting_parties(v_email) as op
      on (
        (op.registry_people_id is not null and v.registry_people_id = op.registry_people_id)
        or (
          op.registry_people_id is null
          and v.registry_people_id is null
          and v.property_id = op.property_id
        )
      )
    where v.poll_id = p_poll_id
      and op.property_id = p_property_id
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
    from public.owner_voting_parties(v_email) as op
    where op.property_id = p_property_id;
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
  from public.owner_voting_parties(v_email) as op
  where op.property_id = p_property_id;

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

revoke all on function public.cast_poll_vote(bigint, bigint, bigint) from public, anon;
grant execute on function public.cast_poll_vote(bigint, bigint, bigint) to authenticated;

comment on function public.cast_poll_vote(bigint, bigint, bigint) is
  'Cast a poll ballot for one owned apartment only. Multi-apartment owners vote each property separately.';

commit;
