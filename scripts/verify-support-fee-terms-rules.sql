-- Support-fee cumulative early / unpaid-principal late / individual terms.
-- ROLLBACK — no lasting writes. Uses uk.support_fee_test_as_of (not client RPC).

\set ON_ERROR_STOP on

begin;

select set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
select set_config('request.jwt.claim.email', 'admin@e2e.local', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

do $$
declare
  v_pid bigint;
  v_area numeric;
  v_year int := 2028;
  v_rate numeric;
  v_base numeric;
  v_early numeric;
  v_aid uuid;
  v_res jsonb;
  v_covered numeric;
  v_deadline timestamptz;
  v_year_start timestamptz;
  v_before_start timestamptz;
  v_after_start timestamptz;
  v_utc_ambiguous timestamptz;
  v_penalty numeric;
  v_unpaid numeric;
  v_led_count int;
  v_props int;
  v_pol_conflict int;
  v_final numeric;
  v_remaining numeric;
  v_pay1 bigint;
  v_pay2 bigint;
  v_disc numeric;
begin
  select count(*) into v_props from public.properties;
  if v_props <> 115 then
    raise exception 'expected 115 properties, got %', v_props;
  end if;

  -- Diagnose published policies where early_deadline >= year_start (do not auto-fix).
  select count(*) into v_pol_conflict
  from public.support_fee_annual_policies p
  where p.status in ('published', 'closed')
    and p.early_payment_deadline is not null
    and p.early_payment_deadline >= public.support_fee_year_start(p.billing_year);
  raise notice 'POLICY_DEADLINE_CONFLICTS=%', v_pol_conflict;

  select p.id, p.area_sqm into v_pid, v_area
  from public.properties p order by p.id limit 1;

  -- Ensure published policy for 2028 with 10/10
  perform public.upsert_support_fee_annual_policy(
    v_year, true, 10, 10,
    public.support_fee_early_deadline(v_year)
  );
  begin
    perform public.publish_support_fee_annual_policy(v_year);
  exception when others then
    null; -- may already be published
  end;

  v_deadline := public.support_fee_early_deadline(v_year);
  v_year_start := public.support_fee_year_start(v_year);
  v_before_start := v_year_start - interval '1 second';
  v_after_start := v_year_start + interval '1 minute';
  -- Europe/Sofia is UTC+2 in winter: 21:30Z is still 31 Dec Sofia (locked);
  -- 22:00Z is 01 Jan 00:00 Sofia (unlocked). UTC calendar day alone must not decide.
  v_utc_ambiguous := timestamptz '2027-12-31 21:30:00+00';

  select r.rate into v_rate from public.resolve_support_tariff_for_year(v_year) r;
  if v_rate is null then
    raise exception 'no tariff for %', v_year;
  end if;
  v_base := round(v_area * v_rate, 2);
  v_early := round(v_base * 0.9, 2);

  -- Charge
  v_res := public.charge_support_fee(v_pid, v_year::text);
  if coalesce((v_res->>'applied')::boolean, false) is not true
     and coalesce(v_res->>'reason','') not like '%exists%' then
    -- if already exists from prior aborted run inside same tx unlikely; try find
    null;
  end if;

  select a.id, a.base_amount, a.early_amount, a.final_amount, a.remaining_due
    into v_aid, v_base, v_early, v_final, v_remaining
  from public.support_fee_assessments a
  where a.property_id = v_pid and a.billing_year = v_year
    and lower(coalesce(a.status,'open')) not in ('void','corrected')
  order by a.created_at desc limit 1;

  if v_aid is null then
    raise exception 'no assessment after charge: %', v_res;
  end if;

  -- --- Terms locked before year_start ---
  perform set_config('uk.support_fee_test_as_of', v_before_start::text, true);
  begin
    v_res := public.set_support_fee_assessment_terms(v_aid, 'waive', 5, 'test before', gen_random_uuid());
    raise exception 'expected terms lock before year_start, got %', v_res;
  exception
    when others then
      if SQLERRM not like '%terms_locked_until_year_start%' then
        raise exception 'unexpected lock error: %', SQLERRM;
      end if;
  end;
  raise notice 'PASS terms_locked_before_year_start';

  -- UTC/local: 21:30Z still locked; 22:00Z unlocked at Sofia year_start
  if public.support_fee_individual_terms_unlocked(v_year, v_utc_ambiguous) then
    raise exception '21:30Z must stay locked (still 31 Dec Sofia)';
  end if;
  if not public.support_fee_individual_terms_unlocked(v_year, timestamptz '2027-12-31 22:00:00+00') then
    raise exception '22:00Z must unlock (01 Jan 00:00 Sofia)';
  end if;
  raise notice 'PASS utc_vs_sofia_lock';

  -- --- Cumulative early: two year-allocations (direct, avoid FIFO older debt) ---
  perform set_config('uk.support_fee_test_as_of', (v_deadline - interval '10 days')::text, true);

  insert into public.support_fee_ledger (
    property_id, kind, amount, period, note, recorded_by, effective_at, idempotency_key
  ) values (
    v_pid, 'payment', round(v_early / 2, 2), v_year::text, 'test partial1', 'admin@e2e.local',
    v_deadline - interval '10 days', gen_random_uuid()
  ) returning id into v_pay1;

  insert into public.support_fee_allocations (
    assessment_id, ledger_entry_id, amount, allocation_type, created_by_email
  ) values (v_aid, v_pay1, round(v_early / 2, 2), 'payment', 'admin@e2e.local');

  v_covered := public.support_fee_allocated_toward_early(v_aid, v_deadline);
  if v_covered + 0.001 >= v_early then
    raise exception 'half payment should not cover early need';
  end if;
  v_res := public.apply_support_fee_early_discount(v_aid, v_deadline - interval '9 days');
  if coalesce((v_res->>'applied')::boolean, false) then
    raise exception 'early applied after first partial: %', v_res;
  end if;

  insert into public.support_fee_ledger (
    property_id, kind, amount, period, note, recorded_by, effective_at, idempotency_key
  ) values (
    v_pid, 'payment', round(v_early - round(v_early / 2, 2), 2), v_year::text, 'test partial2',
    'admin@e2e.local', v_deadline - interval '5 days', gen_random_uuid()
  ) returning id into v_pay2;

  insert into public.support_fee_allocations (
    assessment_id, ledger_entry_id, amount, allocation_type, created_by_email
  ) values (
    v_aid, v_pay2, round(v_early - round(v_early / 2, 2), 2), 'payment', 'admin@e2e.local'
  );

  -- sync applied_payment_amount / remaining for realism
  update public.support_fee_assessments
     set applied_payment_amount = round(coalesce(applied_payment_amount, 0) + v_early, 2),
         remaining_due = greatest(0, round(coalesce(remaining_due, 0) - v_early, 2))
   where id = v_aid;

  v_covered := public.support_fee_allocated_toward_early(v_aid, v_deadline);
  if v_covered + 0.001 < v_early then
    raise exception 'sum of partials should cover early: covered=% need=%', v_covered, v_early;
  end if;
  v_res := public.apply_support_fee_early_discount(v_aid, v_deadline - interval '1 day');
  if not coalesce((v_res->>'applied')::boolean, false) then
    raise exception 'cumulative early failed: %', v_res;
  end if;
  raise notice 'PASS cumulative_early covered=%', v_covered;

  -- --- After year start: late on unpaid principal (fresh assessment path) ---
  -- Use a second property without early
  select p.id, p.area_sqm into v_pid, v_area
  from public.properties p order by p.id offset 1 limit 1;
  v_base := round(v_area * v_rate, 2);

  perform set_config('uk.support_fee_test_as_of', (v_deadline - interval '20 days')::text, true);
  v_res := public.charge_support_fee(v_pid, v_year::text);
  select a.id into v_aid from public.support_fee_assessments a
  where a.property_id = v_pid and a.billing_year = v_year
    and lower(coalesce(a.status,'open')) not in ('void','corrected')
  order by a.created_at desc limit 1;

  -- partial payment 100 before year start (direct alloc to this year)
  insert into public.support_fee_ledger (
    property_id, kind, amount, period, note, recorded_by, effective_at, idempotency_key
  ) values (
    v_pid, 'payment', 100, v_year::text, 'partial late base', 'admin@e2e.local',
    v_deadline - interval '2 days', gen_random_uuid()
  ) returning id into v_pay1;
  insert into public.support_fee_allocations (
    assessment_id, ledger_entry_id, amount, allocation_type, created_by_email
  ) values (v_aid, v_pay1, 100, 'payment', 'admin@e2e.local');
  update public.support_fee_assessments
     set applied_payment_amount = round(coalesce(applied_payment_amount, 0) + 100, 2),
         remaining_due = greatest(0, round(coalesce(remaining_due, 0) - 100, 2))
   where id = v_aid;

  perform set_config('uk.support_fee_test_as_of', v_after_start::text, true);
  v_res := public.apply_support_fee_late_penalty(v_aid, v_after_start);
  if not coalesce((v_res->>'applied')::boolean, false) then
    raise exception 'late penalty failed: %', v_res;
  end if;
  v_unpaid := coalesce((v_res->>'unpaid_principal')::numeric, 0);
  v_penalty := coalesce((v_res->>'penalty_amount')::numeric, 0);
  if v_unpaid is distinct from round(v_base - 100, 2) then
    raise exception 'unpaid principal expected % got % (base %)', round(v_base - 100, 2), v_unpaid, v_base;
  end if;
  if v_penalty is distinct from round(v_unpaid * 0.10, 2) then
    raise exception 'penalty expected % got %', round(v_unpaid * 0.10, 2), v_penalty;
  end if;
  raise notice 'PASS late_unpaid_principal';

  -- Idempotent re-run
  v_res := public.apply_support_fee_late_penalty(v_aid, v_after_start);
  if coalesce((v_res->>'applied')::boolean, false) then
    raise exception 'late penalty duplicated';
  end if;
  raise notice 'PASS late_idempotent';

  -- Terms unlocked + individual 5% + replace to 10%
  v_res := public.set_support_fee_assessment_terms(v_aid, 'policy', 5, 'grant 5%', gen_random_uuid());
  if not coalesce((v_res->>'applied')::boolean, false) then
    raise exception 'set terms 5 failed: %', v_res;
  end if;
  v_disc := round(v_base * 0.05, 2);
  select a.individual_discount_percent, a.final_amount into v_led_count, v_final
  from public.support_fee_assessments a where a.id = v_aid;
  if v_led_count is distinct from 5 then
    raise exception 'individual pct not 5';
  end if;

  v_res := public.set_support_fee_assessment_terms(v_aid, 'policy', 10, 'upgrade to 10%', gen_random_uuid());
  if not coalesce((v_res->>'applied')::boolean, false) then
    raise exception 'set terms 10 failed: %', v_res;
  end if;
  select a.individual_discount_percent into v_led_count from public.support_fee_assessments a where a.id = v_aid;
  if v_led_count is distinct from 10 then
    raise exception 'individual pct not 10 after replace';
  end if;
  -- Net discount ledgers should equal 10% of base, not 15%
  select coalesce(round(sum(
    case when kind = 'individual_discount' then amount
         when kind = 'individual_discount_reversal' then -amount
         else 0 end
  ), 2), 0) into v_disc
  from public.support_fee_ledger
  where property_id = v_pid and period = v_year::text
    and kind in ('individual_discount', 'individual_discount_reversal');
  if abs(v_disc - round(v_base * 0.10, 2)) > 0.02 then
    raise exception 'stacked discount? net=% expected=%', v_disc, round(v_base * 0.10, 2);
  end if;
  raise notice 'PASS individual_replace_not_stack';

  -- Waive surcharge mode preempt on third property (no late yet)
  select p.id into v_pid from public.properties p order by p.id offset 2 limit 1;
  perform set_config('uk.support_fee_test_as_of', (v_deadline - interval '1 day')::text, true);
  perform public.charge_support_fee(v_pid, v_year::text);
  select a.id into v_aid from public.support_fee_assessments a
  where a.property_id = v_pid and a.billing_year = v_year
    and lower(coalesce(a.status,'open')) not in ('void','corrected')
  limit 1;
  perform set_config('uk.support_fee_test_as_of', v_after_start::text, true);
  v_res := public.set_support_fee_assessment_terms(v_aid, 'waive', 0, 'preempt waive', gen_random_uuid());
  v_res := public.apply_support_fee_late_penalty(v_aid, v_after_start);
  if coalesce((v_res->>'applied')::boolean, false) then
    raise exception 'late applied despite waive mode: %', v_res;
  end if;
  if coalesce(v_res->>'reason','') not like '%waive%' then
    raise exception 'expected waive skip reason, got %', v_res;
  end if;
  raise notice 'PASS preempt_surcharge_waive';

  -- Fully paid before year start → no late
  select p.id, p.area_sqm into v_pid, v_area from public.properties p order by p.id offset 3 limit 1;
  v_base := round(v_area * v_rate, 2);
  perform set_config('uk.support_fee_test_as_of', (v_deadline - interval '3 days')::text, true);
  perform public.charge_support_fee(v_pid, v_year::text);
  select a.id into v_aid from public.support_fee_assessments a
  where a.property_id = v_pid and a.billing_year = v_year
    and lower(coalesce(a.status,'open')) not in ('void','corrected') limit 1;
  insert into public.support_fee_ledger (
    property_id, kind, amount, period, note, recorded_by, effective_at, idempotency_key
  ) values (
    v_pid, 'payment', v_base, v_year::text, 'full base', 'admin@e2e.local',
    v_deadline - interval '2 days', gen_random_uuid()
  ) returning id into v_pay1;
  insert into public.support_fee_allocations (
    assessment_id, ledger_entry_id, amount, allocation_type, created_by_email
  ) values (v_aid, v_pay1, v_base, 'payment', 'admin@e2e.local');
  update public.support_fee_assessments
     set applied_payment_amount = round(coalesce(applied_payment_amount, 0) + v_base, 2),
         remaining_due = 0,
         status = 'paid'
   where id = v_aid;
  perform set_config('uk.support_fee_test_as_of', v_after_start::text, true);
  v_res := public.apply_support_fee_late_penalty(v_aid, v_after_start);
  if coalesce((v_res->>'applied')::boolean, false) then
    raise exception 'late on fully paid: %', v_res;
  end if;
  raise notice 'PASS no_late_when_fully_paid';

  -- --- Clawback early when coverage lost; keep when still covered ---
  select p.id, p.area_sqm into v_pid, v_area from public.properties p order by p.id offset 4 limit 1;
  v_base := round(v_area * v_rate, 2);
  v_early := round(v_base * 0.9, 2);
  perform set_config('uk.support_fee_test_as_of', (v_deadline - interval '8 days')::text, true);
  perform public.charge_support_fee(v_pid, v_year::text);
  select a.id into v_aid from public.support_fee_assessments a
  where a.property_id = v_pid and a.billing_year = v_year
    and lower(coalesce(a.status,'open')) not in ('void','corrected') limit 1;
  insert into public.support_fee_ledger (
    property_id, kind, amount, period, note, recorded_by, effective_at, idempotency_key
  ) values (
    v_pid, 'payment', v_early, v_year::text, 'early cover', 'admin@e2e.local',
    v_deadline - interval '6 days', gen_random_uuid()
  ) returning id into v_pay1;
  insert into public.support_fee_allocations (
    assessment_id, ledger_entry_id, amount, allocation_type, created_by_email
  ) values (v_aid, v_pay1, v_early, 'payment', 'admin@e2e.local');
  update public.support_fee_assessments
     set applied_payment_amount = v_early,
         remaining_due = greatest(0, round(v_base - v_early, 2))
   where id = v_aid;
  v_res := public.apply_support_fee_early_discount(v_aid, v_deadline - interval '5 days');
  if not coalesce((v_res->>'applied')::boolean, false) then
    raise exception 'early for clawback setup failed: %', v_res;
  end if;
  -- Remove allocation (simulate reverse effect on coverage) then recheck
  delete from public.support_fee_allocations where ledger_entry_id = v_pay1;
  update public.support_fee_assessments
     set applied_payment_amount = 0, remaining_due = v_base where id = v_aid;
  v_res := public.recheck_support_fee_early_after_payment_change(v_aid, v_deadline - interval '4 days');
  if coalesce((v_res->'clawback'->>'applied')::boolean, false) is distinct from true then
    raise exception 'expected clawback after coverage lost: %', v_res;
  end if;
  select a.early_discount_ledger_id into v_pay2 from public.support_fee_assessments a where a.id = v_aid;
  if v_pay2 is not null then
    raise exception 'early_discount_ledger_id should be cleared after clawback';
  end if;
  raise notice 'PASS early_clawback_when_coverage_lost';

  -- Late-registered payment with early effective_at still qualifies
  select p.id, p.area_sqm into v_pid, v_area from public.properties p order by p.id offset 5 limit 1;
  v_base := round(v_area * v_rate, 2);
  v_early := round(v_base * 0.9, 2);
  perform set_config('uk.support_fee_test_as_of', v_after_start::text, true);
  perform public.charge_support_fee(v_pid, v_year::text);
  select a.id into v_aid from public.support_fee_assessments a
  where a.property_id = v_pid and a.billing_year = v_year
    and lower(coalesce(a.status,'open')) not in ('void','corrected') limit 1;
  -- Payment effective before deadline, registered after year_start
  insert into public.support_fee_ledger (
    property_id, kind, amount, period, note, recorded_by, effective_at, idempotency_key
  ) values (
    v_pid, 'payment', v_early, v_year::text, 'late reg early pay', 'admin@e2e.local',
    v_deadline - interval '2 days', gen_random_uuid()
  ) returning id into v_pay1;
  insert into public.support_fee_allocations (
    assessment_id, ledger_entry_id, amount, allocation_type, created_by_email
  ) values (v_aid, v_pay1, v_early, 'payment', 'admin@e2e.local');
  update public.support_fee_assessments
     set applied_payment_amount = v_early,
         remaining_due = greatest(0, round(v_base - v_early, 2))
   where id = v_aid;
  v_res := public.apply_support_fee_early_discount(v_aid, v_after_start);
  if not coalesce((v_res->>'applied')::boolean, false) then
    raise exception 'late-registered early payment should still qualify: %', v_res;
  end if;
  raise notice 'PASS late_registered_payment_uses_effective_at';

  -- Overpayment retained (no auto refund) after individual discount increase
  select a.remaining_due, a.final_amount into v_remaining, v_final
  from public.support_fee_assessments a where a.id = v_aid;
  -- bump discount 10% on this assessment after early already applied — obligation drops further
  v_res := public.set_support_fee_assessment_terms(v_aid, 'policy', 10, 'ind after early', gen_random_uuid());
  select p.overpayment into v_covered from public.properties p where p.id = v_pid;
  -- remaining may go to 0 / credit; ensure no exception and overpayment not forced negative
  if v_covered is null or v_covered < 0 then
    raise exception 'overpayment became negative: %', v_covered;
  end if;
  raise notice 'PASS overpayment_retained_no_auto_refund over=%', v_covered;

  raise notice 'ALL_SERVER_CHECKS_PASSED props=% conflicts=%', v_props, v_pol_conflict;
end;
$$;

rollback;
