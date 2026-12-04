-- Shared Amadeus 11 upgrade postcheck assertions (read-only).
-- Fail fast with RAISE when an invariant is violated.
-- Expect: migration_count=376, properties_active=115 after quantity_basis / branding upgrade.

do $assert$
declare
  v_migs bigint;
  v_props bigint;
  v_missing text;
begin
  select count(*)::bigint into v_migs from supabase_migrations.schema_migrations;
  if v_migs <> 376 then
    raise exception 'POSTCHECK_FAIL migration_count=% expected=376', v_migs;
  end if;

  select count(*)::bigint into v_props
  from public.properties
  where archived_at is null;
  if v_props <> 115 then
    raise exception 'POSTCHECK_FAIL properties_active=% expected=115', v_props;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'electricity_meters'
      and column_name = 'billing_subject'
  ) then
    raise exception 'POSTCHECK_FAIL missing electricity_meters.billing_subject';
  end if;

  if to_regclass('public.electricity_legal_month_rates') is null then
    raise exception 'POSTCHECK_FAIL missing public.electricity_legal_month_rates';
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'admin_correct_electricity_legal_month_rate'
  ) then
    raise exception 'POSTCHECK_FAIL missing admin_correct_electricity_legal_month_rate';
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'electricity_billing_path'
  ) then
    raise exception 'POSTCHECK_FAIL missing electricity_billing_path';
  end if;

  if to_regclass('public.owner_deposit_accounts') is null then
    raise exception 'POSTCHECK_FAIL missing public.owner_deposit_accounts';
  end if;

  if to_regclass('public.owner_deposit_ledger') is null then
    raise exception 'POSTCHECK_FAIL missing public.owner_deposit_ledger';
  end if;

  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'owner_deposit_accounts' and c.relrowsecurity
  ) then
    raise exception 'POSTCHECK_FAIL owner_deposit_accounts RLS disabled';
  end if;

  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname = 'owner_deposit_ledger' and c.relrowsecurity
  ) then
    raise exception 'POSTCHECK_FAIL owner_deposit_ledger RLS disabled';
  end if;

  select string_agg(fn, ', ' order by fn) into v_missing
  from (
    values
      ('get_owner_deposit_balance'),
      ('owner_list_deposit_ledger'),
      ('admin_owner_deposit_top_up'),
      ('owner_request_deposit_top_up'),
      ('admin_decide_deposit_top_up_request')
  ) as required(fn)
  where not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = required.fn
  );

  if v_missing is not null then
    raise exception 'POSTCHECK_FAIL missing deposit RPCs: %', v_missing;
  end if;

  if not has_table_privilege('authenticated', 'public.staff', 'select') then
    raise exception 'POSTCHECK_FAIL authenticated cannot SELECT public.staff';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'tariff_versions'
      and column_name = 'quantity_basis'
  ) then
    raise exception 'POSTCHECK_FAIL missing tariff_versions.quantity_basis';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'support_fee_assessments'
      and column_name = 'quantity_basis_snapshot'
  ) then
    raise exception 'POSTCHECK_FAIL missing support_fee_assessments.quantity_basis_snapshot';
  end if;

  select string_agg(fn, ', ' order by fn) into v_missing
  from (
    values
      ('support_fee_normalize_quantity_basis'),
      ('support_fee_quantity_sqm'),
      ('is_active_complex_logo_path')
  ) as required(fn)
  where not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = required.fn
  );

  if v_missing is not null then
    raise exception 'POSTCHECK_FAIL missing quantity_basis/branding RPCs: %', v_missing;
  end if;

  raise notice 'POSTCHECK_OK migration_count=% properties_active=%', v_migs, v_props;
end
$assert$;
