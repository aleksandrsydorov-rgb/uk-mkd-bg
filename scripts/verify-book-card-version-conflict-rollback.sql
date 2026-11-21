-- Prove stale_card_version after own save without refreshing local version.
-- Real two-editor conflict also covered. All rolled back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  v_pid bigint := 6; -- apt 2 / A / 1
  v_ver int;
  v_ver2 int;
  v_owners jsonb;
  v_err text;
  v_apts int;
begin
  perform set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);
  perform set_config('request.jwt.claim.role', 'authenticated', true);

  select count(*) into v_apts from public.properties where archived_at is null;
  if v_apts is distinct from 115 then
    raise exception 'FAIL apt count %', v_apts;
  end if;

  select book_card_version into v_ver from public.properties where id = v_pid;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'entity_kind', r.entity_kind,
    'first_name', r.first_name,
    'last_name', r.last_name,
    'email', r.email,
    'ownership_share_percent', r.ownership_share_percent,
    'phone', r.phone
  )), '[]'::jsonb)
    into v_owners
  from public.property_registry_people r
  where r.property_id = v_pid
    and r.relation_type = 'owner'
    and r.deregistered_at is null;

  -- Own save bumps version
  perform public.admin_save_property_book_card_owners(v_pid, v_owners, v_ver);
  select book_card_version into v_ver2 from public.properties where id = v_pid;
  if v_ver2 is not distinct from v_ver then
    raise exception 'FAIL version did not bump after own save';
  end if;
  raise notice 'OK own_save_bumps_version % → %', v_ver, v_ver2;

  -- Stale local version (client bug before fix)
  begin
    perform public.admin_save_property_book_card_owners(v_pid, v_owners, v_ver);
    raise exception 'FAIL expected stale_card_version';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not ilike '%stale_card_version%' then
      raise exception 'FAIL unexpected: %', v_err;
    end if;
    raise notice 'OK stale_after_own_save: %', v_err;
  end;

  -- Fresh version succeeds (client fix path)
  perform public.admin_save_property_book_card_owners(v_pid, v_owners, v_ver2);
  raise notice 'OK save_with_fresh_version';

  -- Simulated second editor: bump then first editor retries old
  select book_card_version into v_ver from public.properties where id = v_pid;
  perform public.admin_save_property_book_card_owners(v_pid, v_owners, v_ver);
  begin
    perform public.admin_save_property_book_card_owners(v_pid, v_owners, v_ver);
    raise exception 'FAIL expected real conflict';
  exception when others then
    get stacked diagnostics v_err = message_text;
    if v_err not ilike '%stale_card_version%' then
      raise exception 'FAIL real conflict unexpected: %', v_err;
    end if;
    raise notice 'OK real_two_editor_conflict: %', v_err;
  end;

  raise notice 'PASS book_card_version_conflict';
end;
$$;

rollback;
