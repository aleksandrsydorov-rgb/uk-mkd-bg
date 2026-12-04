-- Shared Amadeus 11 upgrade precheck assertions (blocking).
-- Expect: migration_count=372, package versions absent, properties_active=115, base 54900 present.

do $assert$
declare
  v_migs bigint;
  v_props bigint;
  v_present text;
begin
  select count(*)::bigint into v_migs from supabase_migrations.schema_migrations;
  if v_migs <> 372 then
    raise exception 'PRECHECK_FAIL migration_count=% expected=372', v_migs;
  end if;

  select count(*)::bigint into v_props
  from public.properties
  where archived_at is null;
  if v_props <> 115 then
    raise exception 'PRECHECK_FAIL properties_active=% expected=115', v_props;
  end if;

  if not exists (
    select 1 from supabase_migrations.schema_migrations where version = '20261130354900'
  ) then
    raise exception 'PRECHECK_FAIL missing base version 20261130354900';
  end if;

  select string_agg(version, ', ' order by version) into v_present
  from supabase_migrations.schema_migrations
  where version in (
    '20261130355000',
    '20261130355100',
    '20261130355200',
    '20261130355300'
  );

  if v_present is not null then
    raise exception 'PRECHECK_FAIL package versions already present: %', v_present;
  end if;

  if not has_table_privilege('authenticated', 'public.staff', 'select') then
    raise exception 'PRECHECK_FAIL authenticated cannot SELECT public.staff';
  end if;

  raise notice 'PRECHECK_OK migration_count=% properties_active=%', v_migs, v_props;
end
$assert$;
