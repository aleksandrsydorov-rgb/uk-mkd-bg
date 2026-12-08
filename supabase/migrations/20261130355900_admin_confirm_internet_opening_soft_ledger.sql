begin;

-- Soft inventarisation often left internet_ledger payments without a subscription.
-- admin_confirm_internet_opening then failed with «conflict existing ledger» (UI: «данные
-- изменены другим пользователем»). Allow confirm when money exists but connection status
-- was never set; also confirm when a subscription already exists without opening_confirmed_at.

create or replace function public.admin_confirm_internet_opening(
  p_property_id bigint,
  p_connection_state text,
  p_connection_date date default null,
  p_transition_date date default null,
  p_paid_through date default null,
  p_opening_debt numeric default null,
  p_opening_credit numeric default null,
  p_source_reference text default null,
  p_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $function$
declare
  v_email text := auth.email();
  v_state text;
  v_res jsonb;
  v_raw text := lower(btrim(coalesce(p_connection_state, '')));
  v_payload jsonb;
  v_debt numeric;
  v_credit numeric;
  v_sub_id uuid;
  v_sofia date := public.tariff_sofia_today();
  v_transition date := coalesce(p_transition_date, v_sofia);
  v_billing_day smallint;
  v_anchor date;
  v_next date;
  v_admin text := convert_from(
    decode('d0b0d0b4d0bcd0b8d0bdd0b8d181d182d180d0b0d186d0b8d18f', 'hex'),
    'utf8'
  );
begin
  if auth.uid() is null then
    raise exception 'admin_confirm_internet_opening: authentication required'
      using errcode = '42501';
  end if;
  if not public.has_staff_role(v_admin) then
    raise exception 'admin_confirm_internet_opening: not allowed'
      using errcode = '42501';
  end if;

  if v_raw in ('active', 'connected', 'подключён', 'подключен', 'активен', 'включен') then
    v_state := 'active';
  elsif v_raw in (
    'inactive', 'disconnected', 'отключён', 'отключен', 'неактивен', 'изключен',
    'не подключён', 'не подключен', 'not connected', 'не е свързан', 'несвързан'
  ) then
    v_state := 'inactive';
  else
    raise exception 'admin_confirm_internet_opening: invalid connection_state'
      using errcode = '22023';
  end if;

  if v_transition > v_sofia then
    raise exception 'admin_confirm_internet_opening: transition date in future'
      using errcode = '22023';
  end if;

  select u.payload into v_payload
  from public.utility_opening_pending u
  where u.property_id = p_property_id
    and u.utility = 'internet'
    and u.status = 'needs_initial'
  limit 1;

  v_debt := p_opening_debt;
  v_credit := p_opening_credit;
  if v_debt is null and v_payload is not null then
    begin
      v_debt := nullif(v_payload->>'debt', '')::numeric;
    exception when others then v_debt := null;
    end;
    if v_debt is null then
      begin
        v_debt := nullif(v_payload->>'opening_debt', '')::numeric;
      exception when others then v_debt := null;
      end;
    end if;
  end if;
  if v_credit is null and v_payload is not null then
    begin
      v_credit := nullif(v_payload->>'credit', '')::numeric;
    exception when others then v_credit := null;
    end;
    if v_credit is null then
      begin
        v_credit := nullif(v_payload->>'opening_credit', '')::numeric;
      exception when others then v_credit := null;
      end;
    end if;
  end if;
  v_debt := coalesce(v_debt, 0);
  v_credit := coalesce(v_credit, 0);

  select s.id into v_sub_id
  from public.internet_subscriptions s
  where s.property_id = p_property_id;

  -- Already has subscription: inventarisation confirm = set status + stamp (keep ledger).
  if v_sub_id is not null then
    update public.internet_subscriptions s
       set status = v_state,
           period_start = coalesce(p_connection_date, s.period_start),
           opening_confirmed_at = coalesce(s.opening_confirmed_at, now()),
           opening_transition_date = coalesce(s.opening_transition_date, v_transition),
           opening_paid_through = coalesce(p_paid_through, s.opening_paid_through),
           opening_source_reference = coalesce(
             nullif(btrim(coalesce(p_source_reference, '')), ''),
             s.opening_source_reference
           ),
           opening_notes = coalesce(
             nullif(btrim(coalesce(p_notes, '')), ''),
             s.opening_notes
           ),
           updated_at = now()
     where s.id = v_sub_id;

    update public.utility_opening_pending u
       set status = 'confirmed',
           confirmed_at = now(),
           confirmed_by_email = v_email,
           updated_at = now(),
           payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object(
             'connection_state', v_state,
             'connection_date', p_connection_date
           )
     where u.property_id = p_property_id
       and u.utility = 'internet'
       and u.status = 'needs_initial';

    return jsonb_build_object(
      'ok', true,
      'utility', 'internet',
      'property_id', p_property_id,
      'connection_state', v_state,
      'opening_confirmed_at', now(),
      'path', 'existing_subscription',
      'charges_generated', false
    );
  end if;

  -- Soft inventarisation: ledger (e.g. payment) without subscription — create shell.
  if exists (
    select 1 from public.internet_ledger l where l.property_id = p_property_id
  ) then
    v_billing_day := least(
      28,
      greatest(1, extract(day from coalesce(p_connection_date, v_transition))::int)
    );
    v_anchor := coalesce(p_connection_date, v_transition);
    if v_state = 'active' then
      v_next := (v_anchor + interval '1 month')::date;
    else
      v_next := null;
    end if;

    insert into public.internet_subscriptions (
      property_id,
      status,
      period_start,
      period_end,
      pending_days,
      billing_day,
      billing_anchor_date,
      next_charge_on,
      billing_mode,
      opening_import,
      opening_transition_date,
      opening_paid_through,
      opening_source_reference,
      opening_notes,
      opening_confirmed_at
    ) values (
      p_property_id,
      v_state,
      p_connection_date,
      null,
      null,
      v_billing_day,
      v_anchor,
      v_next,
      'monthly',
      true,
      v_transition,
      p_paid_through,
      nullif(btrim(coalesce(p_source_reference, '')), ''),
      nullif(btrim(coalesce(p_notes, '')), ''),
      now()
    )
    returning id into v_sub_id;

    -- Optional inventarisation AR only when not already present.
    if v_debt > 0 and not exists (
      select 1 from public.internet_ledger l
      where l.property_id = p_property_id and l.kind = 'opening_debit'
    ) then
      insert into public.internet_ledger (
        property_id, kind, amount_eur, note, recorded_by_email, idempotency_key
      ) values (
        p_property_id,
        'opening_debit',
        round(v_debt, 2),
        'Opening debt on soft inventarisation confirm',
        v_email,
        gen_random_uuid()
      );
    end if;

    if v_credit > 0 and not exists (
      select 1 from public.internet_ledger l
      where l.property_id = p_property_id and l.kind = 'opening_credit'
    ) then
      insert into public.internet_ledger (
        property_id, kind, amount_eur, note, recorded_by_email, idempotency_key
      ) values (
        p_property_id,
        'opening_credit',
        round(v_credit, 2),
        'Opening credit on soft inventarisation confirm',
        v_email,
        gen_random_uuid()
      );
    end if;

    update public.utility_opening_pending u
       set status = 'confirmed',
           confirmed_at = now(),
           confirmed_by_email = v_email,
           updated_at = now(),
           payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object(
             'connection_state', v_state,
             'connection_date', p_connection_date
           )
     where u.property_id = p_property_id
       and u.utility = 'internet'
       and u.status = 'needs_initial';

    return jsonb_build_object(
      'ok', true,
      'utility', 'internet',
      'property_id', p_property_id,
      'connection_state', v_state,
      'subscription_id', v_sub_id,
      'opening_confirmed_at', now(),
      'path', 'soft_ledger_create',
      'charges_generated', false
    );
  end if;

  -- Greenfield: full opening apply.
  v_res := public.internet_opening_apply(
    p_property_id, v_state, 'internet', p_connection_date, p_transition_date,
    p_paid_through, '[]'::jsonb,
    v_debt, v_credit,
    p_source_reference, p_notes, gen_random_uuid(), gen_random_uuid(), true, false
  );

  update public.internet_subscriptions s
     set opening_confirmed_at = coalesce(s.opening_confirmed_at, now())
   where s.property_id = p_property_id;

  update public.utility_opening_pending u
     set status = 'confirmed',
         confirmed_at = now(),
         confirmed_by_email = v_email,
         updated_at = now(),
         payload = coalesce(payload, '{}'::jsonb) || jsonb_build_object(
           'connection_state', v_state,
           'connection_date', p_connection_date
         )
   where u.property_id = p_property_id
     and u.utility = 'internet'
     and u.status = 'needs_initial';

  return jsonb_build_object(
    'ok', true,
    'utility', 'internet',
    'property_id', p_property_id,
    'connection_state', v_state,
    'opening_confirmed_at', now(),
    'apply', v_res,
    'path', 'opening_apply',
    'charges_generated', false
  );
end;
$function$;

revoke all on function public.admin_confirm_internet_opening(
  bigint, text, date, date, date, numeric, numeric, text, text
) from public, anon;
grant execute on function public.admin_confirm_internet_opening(
  bigint, text, date, date, date, numeric, numeric, text, text
) to authenticated;

comment on function public.admin_confirm_internet_opening(
  bigint, text, date, date, date, numeric, numeric, text, text
) is
  'Admin inventarisation confirm for internet connection state. Handles soft ledger-without-subscription and existing unconfirmed subscriptions without false conflict.';

commit;
