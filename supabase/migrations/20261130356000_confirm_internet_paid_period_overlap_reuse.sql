-- Re-enable / confirm paid period: reuse covered ranges, auto-extend past max end,
-- instead of failing on overlap with opening-import or prior prepaid rows.

begin;

create or replace function public.confirm_internet_paid_period(
  p_property_id bigint,
  p_period_start date,
  p_period_end date,
  p_billing_method text,
  p_idempotency_key uuid
)
returns table (
  period_id uuid,
  subscription_id uuid,
  ledger_id uuid,
  calendar_days integer,
  package_count integer,
  extra_days integer,
  package_rate_eur numeric,
  day_rate_eur numeric,
  amount_eur numeric,
  billing_method text,
  charge_created boolean
)
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text := nullif(btrim(auth.email()), '');
  v_uid uuid := auth.uid();
  v_is_staff boolean;
  v_quote record;
  v_sub public.internet_subscriptions%rowtype;
  v_period public.internet_paid_periods%rowtype;
  v_ledger uuid;
  v_wo uuid;
  v_note text;
  v_inserted boolean := false;
  v_eff_start date := p_period_start;
  v_eff_end date := p_period_end;
  v_max_end date;
  v_skip_insert boolean := false;
begin
  if v_uid is null or v_email is null then
    raise exception 'Not authorized.';
  end if;
  if p_idempotency_key is null then
    raise exception 'Idempotency key is required.';
  end if;
  if p_property_id is null then
    raise exception 'Property not found.';
  end if;
  if p_period_start is null or p_period_end is null or p_period_end < p_period_start then
    raise exception 'internet: period end must be on or after period start'
      using errcode = '22023';
  end if;

  v_is_staff := public.has_staff_role('администрация') or public.has_staff_role('инженер');
  if not v_is_staff and not public.owns_property(p_property_id) then
    raise exception 'Not authorized.';
  end if;
  perform public.assert_property_not_service_locked(p_property_id, 'internet');

  select * into v_period
  from public.internet_paid_periods as p
  where p.idempotency_key = p_idempotency_key;
  if found then
    if v_period.property_id is distinct from p_property_id
       or v_period.period_start is distinct from p_period_start
       or v_period.period_end is distinct from p_period_end
       or v_period.billing_method is distinct from lower(btrim(p_billing_method)) then
      raise exception 'Idempotency key conflict.';
    end if;
    return query
    select
      v_period.id, v_period.subscription_id, v_period.ledger_id,
      v_period.calendar_days, v_period.package_count, v_period.extra_days,
      v_period.package_rate_eur, v_period.day_rate_eur, v_period.amount_eur,
      v_period.billing_method, false;
    return;
  end if;

  perform 1 from public.properties as p where p.id = p_property_id for update;
  if not found then
    raise exception 'Property not found.';
  end if;

  select s.* into v_sub
  from public.internet_subscriptions as s
  where s.property_id = p_property_id
  for update;

  if found then
    if v_sub.status = 'pending_disable' then
      raise exception 'request_internet_connect: already connected or pending'
        using errcode = 'P0001';
    end if;
  else
    insert into public.internet_subscriptions (
      property_id, status, period_start, period_end, pending_days,
      billing_day, billing_anchor_date, next_charge_on, billing_mode
    ) values (
      p_property_id, 'pending_enable', p_period_start, p_period_end, null,
      public.internet_billing_day_from_date(p_period_start),
      p_period_start,
      (p_period_end + 1),
      'prepaid_period'
    )
    returning * into v_sub;
  end if;

  -- Exact existing period → reuse (no second charge / no overlap insert).
  select p.* into v_period
  from public.internet_paid_periods as p
  where p.property_id = p_property_id
    and p.period_start = p_period_start
    and p.period_end = p_period_end
  order by p.created_at desc
  limit 1;
  if found then
    v_skip_insert := true;
  else
    -- Fully covered by one existing period (common after opening import / re-enable).
    select p.* into v_period
    from public.internet_paid_periods as p
    where p.property_id = p_property_id
      and p.period_start <= p_period_start
      and p.period_end >= p_period_end
    order by p.period_end desc, p.created_at desc
    limit 1;
    if found then
      v_skip_insert := true;
    else
      select max(p.period_end) into v_max_end
      from public.internet_paid_periods as p
      where p.property_id = p_property_id;

      if v_max_end is not null and v_eff_start <= v_max_end then
        if v_eff_end <= v_max_end then
          raise exception
            'internet: paid periods overlap; next free start is %',
            (v_max_end + 1)::text
            using errcode = '23514';
        end if;
        -- Contiguous or overlapping extension: charge only days after max paid end.
        v_eff_start := v_max_end + 1;
      end if;
    end if;
  end if;

  if not v_skip_insert then
    select q.* into v_quote
    from public.compute_internet_period_quote(
      v_eff_start, v_eff_end, p_billing_method, v_eff_start
    ) as q;

    v_note := format(
      'Интернет · %s · %s–%s · %s дн.',
      case when v_quote.billing_method = 'daily' then 'посуточно' else 'пакет+дни' end,
      v_eff_start::text,
      v_eff_end::text,
      v_quote.calendar_days::text
    );

    if v_quote.amount_eur > 0 then
      v_ledger := public.internet_insert_charge(
        p_property_id,
        v_quote.calendar_days,
        v_quote.amount_eur,
        v_quote.tariff_version_id,
        v_note,
        v_email,
        p_idempotency_key
      );
    else
      v_ledger := null;
    end if;

    begin
      insert into public.internet_paid_periods (
        property_id, subscription_id, period_start, period_end, billing_method,
        calendar_days, package_count, extra_days, package_rate_eur, day_rate_eur,
        amount_eur, tariff_version_id, ledger_id, recorded_by_email, idempotency_key
      ) values (
        p_property_id, v_sub.id, v_eff_start, v_eff_end, v_quote.billing_method,
        v_quote.calendar_days, v_quote.package_count, v_quote.extra_days,
        v_quote.package_rate_eur, v_quote.day_rate_eur, v_quote.amount_eur,
        v_quote.tariff_version_id, v_ledger, v_email, p_idempotency_key
      )
      returning * into v_period;
      v_inserted := true;
    exception
      when unique_violation then
        select p.* into v_period
        from public.internet_paid_periods as p
        where p.idempotency_key = p_idempotency_key
           or (
             p.property_id = p_property_id
             and p.period_start = v_eff_start
             and p.period_end = v_eff_end
           )
        limit 1;
        if v_period.id is null then
          raise;
        end if;
    end;
  end if;

  update public.internet_subscriptions as s
     set billing_mode = 'prepaid_period',
         period_start = least(
           coalesce(s.period_start, p_period_start),
           p_period_start,
           v_period.period_start
         ),
         period_end = greatest(
           coalesce(s.period_end, p_period_end),
           p_period_end,
           v_period.period_end
         ),
         next_charge_on = greatest(
           coalesce(s.period_end, p_period_end),
           p_period_end,
           v_period.period_end
         ) + 1,
         status = case
           when s.status = 'inactive' then 'pending_enable'
           when s.status is null then 'pending_enable'
           else s.status
         end,
         updated_at = now()
   where s.id = v_sub.id
  returning * into v_sub;

  if v_sub.status = 'pending_enable' and v_sub.enable_work_order_id is null then
    v_wo := public.internet_create_system_work_order(v_sub.id, p_property_id, 'enable', v_uid);
    update public.internet_subscriptions as s
       set enable_work_order_id = v_wo, updated_at = now()
     where s.id = v_sub.id
    returning * into v_sub;
  end if;

  return query
  select
    v_period.id, v_sub.id, v_period.ledger_id,
    v_period.calendar_days,
    v_period.package_count,
    v_period.extra_days,
    v_period.package_rate_eur,
    v_period.day_rate_eur,
    v_period.amount_eur,
    v_period.billing_method,
    v_inserted and coalesce(v_period.amount_eur, 0) > 0;
end;
$fn$;

revoke all on function public.confirm_internet_paid_period(bigint, date, date, text, uuid) from public, anon;
grant execute on function public.confirm_internet_paid_period(bigint, date, date, text, uuid) to authenticated;

comment on function public.confirm_internet_paid_period(bigint, date, date, text, uuid) is
  'Confirm prepaid internet period. Reuses exact/covered paid periods (re-enable without overlap error); '
  'auto-extends past max paid end; creates enable WO when subscription is inactive.';

commit;
