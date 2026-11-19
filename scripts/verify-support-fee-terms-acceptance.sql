-- Acceptance for year-targeted payment RPC + terms ACL + cron logic.
-- ROLLBACK only — uses real record_support_payment (no direct allocations).
-- Clock: uk.support_fee_test_as_of (not client).

\set ON_ERROR_STOP on

begin;

select set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
select set_config('request.jwt.claim.email', 'admin@e2e.local', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

do $$
declare
  v_props int;
  v_pid bigint;
  v_area numeric;
  v_year int := 2027;
  v_old_year int := 2026;
  v_rate numeric;
  v_base numeric;
  v_early numeric;
  v_aid_new uuid;
  v_aid_old uuid;
  v_old_rem numeric;
  v_new_rem_before numeric;
  v_new_rem_after numeric;
  v_old_rem_after numeric;
  v_alloc_new numeric;
  v_alloc_old numeric;
  v_res jsonb;
  v_res2 jsonb;
  v_half numeric;
  v_deadline timestamptz;
  v_year_start timestamptz;
  v_before timestamptz;
  v_after timestamptz;
  v_pay1 uuid := gen_random_uuid();
  v_pay2 uuid := gen_random_uuid();
  v_idem uuid;
  v_led_count int;
  v_cron1 jsonb;
  v_cron2 jsonb;
  v_applied1 int;
  v_applied2 int;
  v_disc_led int;
  v_late_led int;
begin
  select count(*) into v_props from public.properties;
  if v_props <> 115 then
    raise exception 'expected 115 properties, got %', v_props;
  end if;

  select p.id, p.area_sqm into v_pid, v_area
  from public.properties p order by p.id offset 10 limit 1;

  begin
    perform public.upsert_support_fee_annual_policy(
      v_year, true, 10, 10, public.support_fee_early_deadline(v_year)
    );
    perform public.publish_support_fee_annual_policy(v_year);
  exception when others then
    null; -- may already be published
  end;
  if not exists (
    select 1 from public.support_fee_annual_policies
    where billing_year = v_year and status = 'published' and enabled
  ) then
    raise exception 'need published policy for %', v_year;
  end if;

  v_deadline := public.support_fee_early_deadline(v_year);
  v_year_start := public.support_fee_year_start(v_year);
  v_before := v_deadline - interval '12 days';
  v_after := v_year_start + interval '2 hours';

  select r.rate into v_rate from public.resolve_support_tariff_for_year(v_year) r;
  if v_rate is null then raise exception 'no tariff for %', v_year; end if;
  v_base := round(v_area * v_rate, 2);
  v_early := round(v_base * 0.9, 2);
  v_half := round(v_early / 2, 2);

  -- Ensure 2027 charge exists
  perform set_config('uk.support_fee_test_as_of', v_before::text, true);
  perform public.charge_support_fee(v_pid, v_year::text);
  select a.id, a.remaining_due into v_aid_new, v_new_rem_before
  from public.support_fee_assessments a
  where a.property_id = v_pid and a.billing_year = v_year
    and lower(coalesce(a.status,'open')) not in ('void','corrected')
    and coalesce(a.opening_import, false) is not true
  order by a.created_at desc limit 1;
  if v_aid_new is null then raise exception 'no 2027 assessment'; end if;

  -- Ensure older open debt (2026 opening or synthetic remaining)
  select a.id, a.remaining_due into v_aid_old, v_old_rem
  from public.support_fee_assessments a
  where a.property_id = v_pid and a.billing_year = v_old_year
    and lower(coalesce(a.status,'open')) not in ('void','corrected')
    and a.remaining_due > 0
  order by a.created_at desc limit 1;

  if v_aid_old is null or v_old_rem <= 0 then
    -- bump an existing 2026 row remaining for the scenario (tx-local)
    select a.id into v_aid_old
    from public.support_fee_assessments a
    where a.property_id = v_pid and a.billing_year = v_old_year
    order by a.created_at desc limit 1;
    if v_aid_old is null then
      raise exception 'no 2026 assessment to use as old debt';
    end if;
    update public.support_fee_assessments
       set remaining_due = 200, status = 'open'
     where id = v_aid_old;
    update public.properties
       set debt = round(coalesce(debt, 0) + 200, 2)
     where id = v_pid;
    v_old_rem := 200;
  end if;

  -- Sync property debt to cover both remainings for realism
  update public.properties p
     set debt = (
       select coalesce(sum(round(a.remaining_due, 2)), 0)
       from public.support_fee_assessments a
       where a.property_id = p.id
         and lower(coalesce(a.status,'open')) not in ('void','corrected')
     )
   where p.id = v_pid;

  select a.remaining_due into v_new_rem_before from public.support_fee_assessments a where a.id = v_aid_new;
  select a.remaining_due into v_old_rem from public.support_fee_assessments a where a.id = v_aid_old;

  -- --- 1) Year-targeted payment via real RPC (not direct alloc) ---
  v_res := public.record_support_payment(
    v_pid,
    v_half,
    'acceptance year target 1',
    v_pay1,
    v_before,
    null, null, null,
    v_year
  );
  if coalesce((v_res->>'idempotent')::boolean, false) then
    raise exception 'unexpected idempotent on first pay: %', v_res;
  end if;

  select coalesce(sum(al.amount), 0) into v_alloc_new
  from public.support_fee_allocations al
  join public.support_fee_ledger l on l.id = al.ledger_entry_id
  where al.assessment_id = v_aid_new and l.idempotency_key = v_pay1;

  select coalesce(sum(al.amount), 0) into v_alloc_old
  from public.support_fee_allocations al
  join public.support_fee_ledger l on l.id = al.ledger_entry_id
  where al.assessment_id = v_aid_old and l.idempotency_key = v_pay1;

  if v_alloc_new is distinct from v_half then
    raise exception 'expected full amount on 2027, got % (res %)', v_alloc_new, v_res;
  end if;
  if v_alloc_old <> 0 then
    raise exception 'old debt absorbed payment via FIFO: old_alloc=%', v_alloc_old;
  end if;

  select a.remaining_due into v_old_rem_after from public.support_fee_assessments a where a.id = v_aid_old;
  if v_old_rem_after is distinct from v_old_rem then
    raise exception 'old remaining changed: before=% after=%', v_old_rem, v_old_rem_after;
  end if;
  raise notice 'PASS year_targeted_not_fifo_old alloc_new=% old_unchanged=%', v_alloc_new, v_old_rem_after;

  -- Preview match: remaining on 2027 should drop by half
  select a.remaining_due into v_new_rem_after from public.support_fee_assessments a where a.id = v_aid_new;
  if round(v_new_rem_before - v_half, 2) is distinct from round(v_new_rem_after, 2) then
    raise exception 'preview/result mismatch: before=% half=% after=%',
      v_new_rem_before, v_half, v_new_rem_after;
  end if;
  raise notice 'PASS preview_matches_saved remaining % -> %', v_new_rem_before, v_new_rem_after;

  -- --- 2) Second payment → cumulative early via RPC ---
  v_res2 := public.record_support_payment(
    v_pid,
    round(v_early - v_half, 2),
    'acceptance year target 2',
    v_pay2,
    v_before + interval '1 day',
    null, null, null,
    v_year
  );
  select count(*) into v_disc_led
  from public.support_fee_ledger l
  where l.property_id = v_pid and l.kind = 'early_discount' and l.period = v_year::text
    and not exists (
      select 1 from public.support_fee_ledger r
      where r.kind = 'early_discount_reversal' and r.reverses_ledger_id = l.id
    );
  if v_disc_led < 1 then
    raise exception 'cumulative early not applied after two RPC payments: % / %', v_res, v_res2;
  end if;
  -- Idempotent early re-apply
  perform public.apply_support_fee_early_discount(v_aid_new, v_before + interval '2 days');
  select count(*) into v_led_count
  from public.support_fee_ledger l
  where l.property_id = v_pid and l.kind = 'early_discount' and l.period = v_year::text;
  if v_led_count <> v_disc_led then
    raise exception 'early discount duplicated on re-apply';
  end if;
  raise notice 'PASS cumulative_early_via_rpc disc_ledgers=%', v_disc_led;

  -- --- 3) Idempotent repeat payment key ---
  v_res := public.record_support_payment(
    v_pid, v_half, 'acceptance year target 1', v_pay1, v_before, null, null, null, v_year
  );
  if coalesce((v_res->>'idempotent')::boolean, false) is not true then
    raise exception 'repeat idempotency key should be idempotent: %', v_res;
  end if;
  raise notice 'PASS payment_idempotent_replay';

  -- --- 4) Admin before year_start cannot set terms ---
  perform set_config('uk.support_fee_test_as_of', v_before::text, true);
  begin
    perform public.set_support_fee_assessment_terms(v_aid_new, 'waive', 5, 'admin too early', gen_random_uuid());
    raise exception 'admin should be locked before year_start';
  exception when others then
    if SQLERRM not like '%terms_locked_until_year_start%' then
      raise exception 'unexpected admin lock error: %', SQLERRM;
    end if;
  end;
  raise notice 'PASS admin_locked_before_year_start';

  -- --- 5) Accountant can pay, cannot set terms ---
  if not exists (select 1 from public.staff where lower(btrim(email)) = 'accountant@e2e.local') then
    insert into public.staff (name, email, role, active)
    values ('E2E Accountant', 'accountant@e2e.local', 'бухгалтер', true);
  else
    update public.staff
       set role = 'бухгалтер', active = true
     where lower(btrim(email)) = 'accountant@e2e.local';
  end if;
  perform set_config('request.jwt.claim.email', 'accountant@e2e.local', true);
  perform set_config('uk.support_fee_test_as_of', v_after::text, true);

  v_idem := gen_random_uuid();
  begin
    v_res := public.record_support_payment(
      v_pid, 1.00, 'accountant pay ok', v_idem, v_after, null, null, null, v_year
    );
  exception when others then
    raise exception 'accountant should record payment: %', SQLERRM;
  end;
  raise notice 'PASS accountant_can_pay';

  begin
    perform public.set_support_fee_assessment_terms(v_aid_new, 'policy', 5, 'acct try', gen_random_uuid());
    raise exception 'accountant must not set terms';
  exception when others then
    if SQLERRM not like '%admin only%' and SQLERRM not like '%not allowed%' and SQLERRM not like '%admin%' then
      raise exception 'unexpected accountant terms error: %', SQLERRM;
    end if;
  end;
  raise notice 'PASS accountant_cannot_set_terms';

  -- restore admin for cron checks
  perform set_config('request.jwt.claim.email', 'admin@e2e.local', true);

  -- --- 6) Late cron processor: new logic + missed-run idempotency ---
  -- Fresh property without early
  select p.id, p.area_sqm into v_pid, v_area from public.properties p order by p.id offset 11 limit 1;
  v_base := round(v_area * v_rate, 2);
  perform set_config('uk.support_fee_test_as_of', v_before::text, true);
  perform public.charge_support_fee(v_pid, v_year::text);
  select a.id into v_aid_new from public.support_fee_assessments a
  where a.property_id = v_pid and a.billing_year = v_year
    and lower(coalesce(a.status,'open')) not in ('void','corrected')
    and coalesce(a.opening_import,false) is not true
  limit 1;

  -- Simulate downtime: jump past year_start and run batch twice
  perform set_config('uk.support_fee_test_as_of', (v_year_start + interval '40 days')::text, true);
  -- process_support_fee_late_penalties requires service_role / postgres / can_manage
  v_cron1 := public.process_support_fee_late_penalties(v_year_start + interval '40 days');
  v_cron2 := public.process_support_fee_late_penalties(v_year_start + interval '41 days');
  v_applied1 := coalesce((v_cron1->>'applied')::int, 0);
  v_applied2 := coalesce((v_cron2->>'applied')::int, 0);

  select count(*) into v_late_led
  from public.support_fee_ledger l
  where l.property_id = v_pid and l.kind = 'late_penalty' and l.period = v_year::text;

  if v_late_led < 1 then
    raise exception 'cron/process did not apply late for unpaid year: cron1=%', v_cron1;
  end if;
  if v_applied2 > 0 and v_late_led > 1 then
    raise exception 'missed-run reprocess duplicated late: cron1=% cron2=% led=%', v_cron1, v_cron2, v_late_led;
  end if;
  perform public.apply_support_fee_late_penalty(v_aid_new, v_year_start + interval '42 days');
  select count(*) into v_led_count
  from public.support_fee_ledger l
  where l.property_id = v_pid and l.kind = 'late_penalty' and l.period = v_year::text;
  if v_led_count <> v_late_led then
    raise exception 'late duplicated on direct re-apply';
  end if;
  raise notice 'PASS cron_late_missed_run_idempotent applied1=% applied2=% late_led=%',
    v_applied1, v_applied2, v_late_led;

  -- Confirm process function body references unpaid-principal path (runtime already did)
  if not exists (
    select 1 from pg_proc
    where proname = 'process_support_fee_late_penalties'
      and pg_get_functiondef(oid) ilike '%apply_support_fee_late_penalty%'
  ) then
    raise exception 'process_support_fee_late_penalties does not call apply_support_fee_late_penalty';
  end if;
  raise notice 'PASS cron_calls_new_late_logic';

  raise notice 'ALL_ACCEPTANCE_CHECKS_PASSED props=%', v_props;
end;
$$;

rollback;
