-- ROLLBACK verification: payment effective_at window + quote by receipt date.
-- Uses uk.support_fee_test_as_of; no real emails/cron. Isolated year 2098.

begin;

select set_config('request.jwt.claim.sub', '41fb7be1-8355-412d-af12-3f38655a5f5b', true);
select set_config('request.jwt.claim.email', 'admin@e2e.local', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('uk.support_fee_test_as_of', '2026-11-19 12:00:00+02', true);

do $$
declare
  v_today date := public.support_fee_sofia_calendar_date(public.support_fee_clock_now());
  v_ok timestamptz;
  v_pid bigint;
  v_aid uuid;
  v_q jsonb;
  v_base numeric;
  v_early numeric;
begin
  if v_today is distinct from date '2026-11-19' then
    raise exception 'clock today=%', v_today;
  end if;

  -- window: today and today-3 ok
  v_ok := public.support_fee_assert_payment_effective_at(timestamptz '2026-11-19 12:00:00+02');
  v_ok := public.support_fee_assert_payment_effective_at(timestamptz '2026-11-16 12:00:00+02');

  begin
    perform public.support_fee_assert_payment_effective_at(timestamptz '2026-11-15 12:00:00+02');
    raise exception 'expected reject today-4';
  exception when others then
    if sqlerrm not like '%older than 3%' and sqlerrm not like '%effective_at%' then
      raise;
    end if;
  end;

  begin
    perform public.support_fee_assert_payment_effective_at(timestamptz '2026-11-20 12:00:00+02');
    raise exception 'expected reject tomorrow';
  exception when others then
    if sqlerrm not like '%future%' and sqlerrm not like '%effective_at%' then
      raise;
    end if;
  end;

  -- year boundary relative to clock
  perform set_config('uk.support_fee_test_as_of', '2027-01-02 10:00:00+02', true);
  v_ok := public.support_fee_assert_payment_effective_at(timestamptz '2026-12-31 12:00:00+02'); -- within 3 days
  begin
    perform public.support_fee_assert_payment_effective_at(timestamptz '2026-12-29 12:00:00+02');
    raise exception 'expected reject Dec 29 when today Jan 2';
  exception when others then
    if sqlerrm not like '%older than 3%' and sqlerrm not like '%effective_at%' then
      raise;
    end if;
  end;

  perform set_config('uk.support_fee_test_as_of', '2026-11-19 12:00:00+02', true);

  select count(*) into v_base from public.properties;
  if v_base <> 115 then raise exception 'props=%', v_base; end if;

  select p.id into v_pid from public.properties p order by p.id offset 30 limit 1;

  begin
    perform public.upsert_support_fee_annual_policy(
      2098, true, 10, 10, public.support_fee_early_deadline(2098)
    );
    perform public.publish_support_fee_annual_policy(2098);
  exception when others then null;
  end;

  update public.support_fee_assessments a
     set late_penalty_ledger_id = null, early_discount_ledger_id = null,
         individual_discount_ledger_id = null
   where a.property_id = v_pid and a.billing_year = 2098;
  delete from public.support_fee_allocations al
   using public.support_fee_assessments a
   where al.assessment_id = a.id and a.property_id = v_pid and a.billing_year = 2098;
  delete from public.support_fee_ledger l
   where l.property_id = v_pid and l.period = '2098';
  delete from public.support_fee_assessments a
   where a.property_id = v_pid and a.billing_year = 2098;

  perform set_config('uk.support_fee_test_as_of',
    (public.support_fee_early_deadline(2098) - interval '20 days')::text, true);
  perform public.charge_support_fee(v_pid, '2098');

  select a.id, a.base_amount, a.early_amount
    into v_aid, v_base, v_early
  from public.support_fee_assessments a
  where a.property_id = v_pid and a.billing_year = 2098
  order by a.created_at desc limit 1;

  if v_aid is null then raise exception 'no assessment'; end if;

  -- Quote before deadline: early eligible, amount_due = early_amount
  v_q := public.quote_support_fee_year_payment(
    v_pid, 2098, public.support_fee_early_deadline(2098) - interval '5 days'
  );
  if coalesce((v_q->>'early_eligible')::boolean, false) is not true then
    raise exception 'expected early_eligible: %', v_q;
  end if;
  if round((v_q->>'amount_due')::numeric, 2) is distinct from round(v_early, 2) then
    raise exception 'amount_due=% early=% q=%', v_q->>'amount_due', v_early, v_q;
  end if;
  if round((v_q->>'obligation')::numeric, 2) is distinct from round(v_early, 2) then
    raise exception 'obligation should equal early: %', v_q;
  end if;

  -- Dec 31 receipt while wall clock is Jan 2: early by receipt
  perform set_config('uk.support_fee_test_as_of', '2099-01-02 10:00:00+02', true);
  v_q := public.quote_support_fee_year_payment(
    v_pid, 2098, public.support_fee_early_deadline(2098) - interval '1 hour'
  );
  if coalesce((v_q->>'early_eligible')::boolean, false) is not true then
    raise exception 'Jan register / Dec receipt should stay early: %', v_q;
  end if;
  -- terms unlock uses real clock (Jan 2 of 2099) — for year 2098 should be unlocked
  if coalesce((v_q->>'terms_unlocked')::boolean, false) is not true then
    raise exception 'terms should unlock by server clock: %', v_q;
  end if;

  -- Payment path rejects old date
  perform set_config('uk.support_fee_test_as_of', '2026-11-19 12:00:00+02', true);
  begin
    perform public.record_support_payment(
      v_pid, 1.00, 'sf_pay_date_test', gen_random_uuid(),
      timestamptz '2026-11-10 12:00:00+02', null, null, null, 2098
    );
    raise exception 'record should reject old effective_at';
  exception when others then
    if sqlerrm not like '%older than 3%' and sqlerrm not like '%effective_at%' then
      raise;
    end if;
  end;

  -- Viewing quote does not create ledger rows
  if exists (
    select 1 from public.support_fee_ledger
    where property_id = v_pid and period = '2098' and kind = 'payment'
  ) then
    raise exception 'quote must not create payments';
  end if;

  raise notice 'SF_PAY_DATE_CHECKS_OK pid=% early=%', v_pid, v_early;
end $$;

rollback;
