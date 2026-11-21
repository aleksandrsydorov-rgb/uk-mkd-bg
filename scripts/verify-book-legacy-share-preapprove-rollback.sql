-- Legacy pre-approve share fix + post-approve share block. All rolled back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_props int;
  v_legacy bigint := 5;   -- apt 1 A/1 legacy, unapproved, shares 50+40
  v_approved bigint := 10; -- apt 6 approved
  v_o1 bigint;
  v_o2 bigint;
  v_e1 text;
  v_e2 text;
  v_s1 numeric;
  v_s2 numeric;
  v_ve1 boolean;
  v_ve2 boolean;
  v_ver int;
  v_err text;
  v_sum numeric;
begin
  perform set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  select count(*) into v_props from public.properties;
  if v_props is distinct from 115 then
    raise exception 'VERIFY FAIL: expected 115 properties, got %', v_props;
  end if;

  select book_card_version into v_ver from public.properties where id = v_legacy;
  if not exists (
    select 1 from public.properties p
    where p.id = v_legacy
      and p.book_card_approved_at is null
      and coalesce(p.book_card_legacy_access, false) = true
  ) then
    raise exception 'VERIFY FAIL: property % is not legacy unapproved', v_legacy;
  end if;

  select r.id, lower(r.email), r.ownership_share_percent, r.voting_eligible
    into v_o1, v_e1, v_s1, v_ve1
  from public.property_registry_people r
  where r.property_id = v_legacy and r.relation_type = 'owner' and r.deregistered_at is null
  order by r.id limit 1;

  select r.id, lower(r.email), r.ownership_share_percent, r.voting_eligible
    into v_o2, v_e2, v_s2, v_ve2
  from public.property_registry_people r
  where r.property_id = v_legacy and r.relation_type = 'owner' and r.deregistered_at is null
  order by r.id offset 1 limit 1;

  if v_o1 is null or v_o2 is null then
    raise exception 'VERIFY FAIL: need two owners on legacy apt';
  end if;
  raise notice 'OK legacy owners % share=% / % share=% sum=%',
    v_o1, v_s1, v_o2, v_s2, coalesce(v_s1,0)+coalesce(v_s2,0);

  -- 1) Correct shares to 60/40 on legacy pre-approve — allowed
  perform public.admin_save_property_book_card_owners(
    v_legacy,
    jsonb_build_array(
      jsonb_build_object(
        'id', v_o1,
        'entity_kind', 'natural_person',
        'first_name', 'Иван',
        'last_name', 'Тестов',
        'email', v_e1,
        'ownership_share_percent', 60,
        'ideal_parts_percent', null
      ),
      jsonb_build_object(
        'id', v_o2,
        'entity_kind', 'natural_person',
        'first_name', 'ПППППППП',
        'last_name', 'РРРРРРР',
        'email', v_e2,
        'ownership_share_percent', 40,
        'ideal_parts_percent', null
      )
    ),
    v_ver
  );

  select coalesce(sum(r.ownership_share_percent), 0) into v_sum
  from public.property_registry_people r
  where r.property_id = v_legacy and r.relation_type = 'owner' and r.deregistered_at is null;
  if abs(v_sum - 100) > 0.000001 then
    raise exception 'VERIFY FAIL: expected share sum 100 after legacy fix, got %', v_sum;
  end if;

  if exists (
    select 1 from public.property_registry_people r
    where r.id in (v_o1, v_o2)
      and (
        (r.id = v_o1 and (lower(r.email) is distinct from v_e1 or r.voting_eligible is distinct from v_ve1))
        or (r.id = v_o2 and (lower(r.email) is distinct from v_e2 or r.voting_eligible is distinct from v_ve2))
      )
  ) then
    raise exception 'VERIFY FAIL: email or voting_eligible changed on legacy share fix';
  end if;
  raise notice 'OK legacy_share_fix_allowed sum=% access_preserved', v_sum;

  -- 2) Email change still blocked on legacy
  begin
    perform public.admin_save_property_book_card_owners(
      v_legacy,
      jsonb_build_array(
        jsonb_build_object(
          'id', v_o1, 'entity_kind', 'natural_person',
          'first_name', 'Иван', 'last_name', 'Тестов',
          'email', 'blocked-legacy@example.test',
          'ownership_share_percent', 60
        ),
        jsonb_build_object(
          'id', v_o2, 'entity_kind', 'natural_person',
          'first_name', 'ПППППППП', 'last_name', 'РРРРРРР',
          'email', v_e2,
          'ownership_share_percent', 40
        )
      ),
      (select book_card_version from public.properties where id = v_legacy)
    );
    raise exception 'VERIFY FAIL: legacy email change should block';
  exception
    when others then
      get stacked diagnostics v_err = message_text;
      if v_err not ilike '%email_change_blocked%' then
        raise exception 'VERIFY FAIL: expected email_change_blocked, got %', v_err;
      end if;
      raise notice 'OK legacy_email_still_blocked';
  end;

  -- 3) Composition add still blocked on legacy
  begin
    perform public.admin_save_property_book_card_owners(
      v_legacy,
      jsonb_build_array(
        jsonb_build_object(
          'id', v_o1, 'entity_kind', 'natural_person',
          'first_name', 'Иван', 'last_name', 'Тестов',
          'email', v_e1, 'ownership_share_percent', 50
        ),
        jsonb_build_object(
          'id', v_o2, 'entity_kind', 'natural_person',
          'first_name', 'ПППППППП', 'last_name', 'РРРРРРР',
          'email', v_e2, 'ownership_share_percent', 30
        ),
        jsonb_build_object(
          'entity_kind', 'natural_person',
          'first_name', 'Нов', 'last_name', 'Собственик',
          'email', 'new-owner@example.test', 'ownership_share_percent', 20
        )
      ),
      (select book_card_version from public.properties where id = v_legacy)
    );
    raise exception 'VERIFY FAIL: legacy composition add should block';
  exception
    when others then
      get stacked diagnostics v_err = message_text;
      if v_err not ilike '%composition_add_blocked%' then
        raise exception 'VERIFY FAIL: expected composition_add_blocked, got %', v_err;
      end if;
      raise notice 'OK legacy_composition_still_blocked';
  end;

  -- 4) Approved card: share change still blocked
  if not exists (
    select 1 from public.properties p
    where p.id = v_approved and p.book_card_approved_at is not null
  ) then
    raise exception 'VERIFY FAIL: property % not approved', v_approved;
  end if;

  declare
    v_ao bigint;
    v_ae text;
    v_as numeric;
    v_af text;
    v_al text;
    v_ak text;
    v_aver int;
  begin
    select r.id, lower(r.email), r.ownership_share_percent,
           r.first_name, r.last_name, r.entity_kind
      into v_ao, v_ae, v_as, v_af, v_al, v_ak
    from public.property_registry_people r
    where r.property_id = v_approved and r.relation_type = 'owner' and r.deregistered_at is null
    order by r.id limit 1;
    select book_card_version into v_aver from public.properties where id = v_approved;

    begin
      perform public.admin_save_property_book_card_owners(
        v_approved,
        jsonb_build_array(jsonb_build_object(
          'id', v_ao,
          'entity_kind', coalesce(v_ak, 'natural_person'),
          'first_name', v_af,
          'last_name', v_al,
          'email', v_ae,
          'ownership_share_percent', case when coalesce(v_as,100) = 100 then 99 else 100 end
        )),
        v_aver
      );
      raise exception 'VERIFY FAIL: approved share change should block';
    exception
      when others then
        get stacked diagnostics v_err = message_text;
        if v_err not ilike '%share_change_blocked%' then
          raise exception 'VERIFY FAIL: expected share_change_blocked on approved, got %', v_err;
        end if;
        raise notice 'OK approved_share_still_blocked';
    end;
  end;

  raise notice 'VERIFY PASS book_legacy_share_preapprove';
end $$;

rollback;

select count(*) as properties from public.properties;
select id, ownership_share_percent
from public.property_registry_people
where property_id = 5 and relation_type = 'owner' and deregistered_at is null
order by id;
