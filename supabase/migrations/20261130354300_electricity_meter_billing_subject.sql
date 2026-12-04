-- Electricity meter billing subject (natural|legal) independent of Book owner entity_kind.
-- Staff (admin/engineer) set it on the meter card with a required reason; history is retained.
-- Natural path: auto-charge from published natural tariff (unchanged).
-- Legal path: reading stored, then staff confirm rates (unchanged).

alter table public.electricity_meters
  add column if not exists billing_subject text;

update public.electricity_meters as m
   set billing_subject = case public.property_ownership_composition(m.property_id, null)
     when 'legal' then 'legal'
     else 'natural'
   end
 where m.billing_subject is null;

alter table public.electricity_meters
  alter column billing_subject set default 'natural';

update public.electricity_meters
   set billing_subject = 'natural'
 where billing_subject is null;

alter table public.electricity_meters
  alter column billing_subject set not null;

alter table public.electricity_meters
  drop constraint if exists electricity_meters_billing_subject_check;

alter table public.electricity_meters
  add constraint electricity_meters_billing_subject_check
  check (billing_subject in ('natural', 'legal'));

comment on column public.electricity_meters.billing_subject is
  'Billing path for this meter: natural = auto published tariff; legal = pending staff rate confirmation. Independent of Book owner entity_kind.';

create table if not exists public.electricity_meter_billing_subject_history (
  id bigint generated always as identity primary key,
  meter_id uuid not null references public.electricity_meters (id) on delete cascade,
  property_id bigint not null references public.properties (id) on delete restrict,
  from_subject text,
  to_subject text not null check (to_subject in ('natural', 'legal')),
  reason text not null,
  changed_by_email text not null,
  changed_at timestamptz not null default now(),
  constraint electricity_meter_billing_subject_history_reason_not_blank
    check (length(btrim(reason)) > 0),
  constraint electricity_meter_billing_subject_history_by_not_blank
    check (length(btrim(changed_by_email)) > 0),
  constraint electricity_meter_billing_subject_history_from_check
    check (from_subject is null or from_subject in ('natural', 'legal'))
);

create index if not exists electricity_meter_billing_subject_history_meter_idx
  on public.electricity_meter_billing_subject_history (meter_id, changed_at desc);

alter table public.electricity_meter_billing_subject_history enable row level security;

drop policy if exists electricity_meter_billing_subject_history_staff_select
  on public.electricity_meter_billing_subject_history;
create policy electricity_meter_billing_subject_history_staff_select
  on public.electricity_meter_billing_subject_history
  for select
  to authenticated
  using (
    public.has_staff_role('администрация')
    or public.has_staff_role('инженер')
  );

revoke all on table public.electricity_meter_billing_subject_history from public, anon;
grant select on table public.electricity_meter_billing_subject_history to authenticated;

-- Effective billing path for a reading: meter setting wins; legacy fallback to ownership.
create or replace function public.electricity_billing_path(
  p_meter_id uuid,
  p_property_id bigint,
  p_as_of date default null
)
returns text
language plpgsql
stable
security definer
set search_path to ''
as $fn$
declare
  v_subject text;
  v_comp text;
begin
  if p_meter_id is not null then
    select m.billing_subject
      into v_subject
    from public.electricity_meters as m
    where m.id = p_meter_id;
    if v_subject in ('natural', 'legal') then
      return v_subject;
    end if;
  end if;

  v_comp := public.property_ownership_composition(p_property_id, p_as_of);
  if v_comp = 'natural' then
    return 'natural';
  end if;
  return 'legal';
end;
$fn$;

revoke all on function public.electricity_billing_path(uuid, bigint, date) from public, anon;
grant execute on function public.electricity_billing_path(uuid, bigint, date) to authenticated;
grant execute on function public.electricity_billing_path(uuid, bigint, date) to service_role;

create or replace function public.admin_set_electricity_meter_billing_subject(
  p_meter_id uuid,
  p_subject text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_email text;
  v_meter public.electricity_meters%rowtype;
  v_subject text;
  v_reason text;
begin
  perform public.assert_building_module_workplace_ready('electricity');

  v_email := nullif(btrim(auth.email()), '');
  if v_email is null then
    raise exception 'Not authorized.';
  end if;
  if not public.has_staff_role('администрация')
     and not public.has_staff_role('инженер') then
    raise exception 'Not authorized.';
  end if;

  v_subject := lower(nullif(btrim(coalesce(p_subject, '')), ''));
  if v_subject is null or v_subject not in ('natural', 'legal') then
    raise exception 'electricity: billing_subject must be natural or legal'
      using errcode = '22023';
  end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is null then
    raise exception 'electricity: billing_subject change reason required'
      using errcode = '22023';
  end if;

  select m.* into v_meter
  from public.electricity_meters as m
  where m.id = p_meter_id
  for update;
  if not found then
    raise exception 'electricity: meter not found' using errcode = 'P0002';
  end if;
  if v_meter.retired_at is not null then
    raise exception 'electricity: meter is retired' using errcode = 'P0001';
  end if;

  if v_meter.billing_subject is not distinct from v_subject then
    return jsonb_build_object(
      'ok', true,
      'unchanged', true,
      'meter_id', v_meter.id,
      'billing_subject', v_meter.billing_subject
    );
  end if;

  insert into public.electricity_meter_billing_subject_history (
    meter_id, property_id, from_subject, to_subject, reason, changed_by_email
  ) values (
    v_meter.id, v_meter.property_id, v_meter.billing_subject, v_subject, v_reason, v_email
  );

  update public.electricity_meters as m
     set billing_subject = v_subject
   where m.id = v_meter.id;

  return jsonb_build_object(
    'ok', true,
    'unchanged', false,
    'meter_id', v_meter.id,
    'from_subject', v_meter.billing_subject,
    'billing_subject', v_subject,
    'reason', v_reason
  );
end;
$fn$;

revoke all on function public.admin_set_electricity_meter_billing_subject(uuid, text, text)
  from public, anon;
grant execute on function public.admin_set_electricity_meter_billing_subject(uuid, text, text)
  to authenticated;

create or replace function public.admin_list_electricity_meter_billing_subject_history(
  p_meter_id uuid,
  p_limit integer default 40
)
returns table (
  id bigint,
  meter_id uuid,
  property_id bigint,
  from_subject text,
  to_subject text,
  reason text,
  changed_by_email text,
  changed_at timestamptz
)
language plpgsql
stable
security definer
set search_path to ''
as $fn$
begin
  if nullif(btrim(auth.email()), '') is null then
    raise exception 'Not authorized.';
  end if;
  if not public.has_staff_role('администрация')
     and not public.has_staff_role('инженер') then
    raise exception 'Not authorized.';
  end if;

  return query
  select
    h.id,
    h.meter_id,
    h.property_id,
    h.from_subject,
    h.to_subject,
    h.reason,
    h.changed_by_email,
    h.changed_at
  from public.electricity_meter_billing_subject_history as h
  where h.meter_id = p_meter_id
  order by h.changed_at desc, h.id desc
  limit greatest(1, least(coalesce(p_limit, 40), 200));
end;
$fn$;

revoke all on function public.admin_list_electricity_meter_billing_subject_history(uuid, integer)
  from public, anon;
grant execute on function public.admin_list_electricity_meter_billing_subject_history(uuid, integer)
  to authenticated;

-- Preserve billing_subject on meter replace (same signature as 20261130352500).
create or replace function public.replace_electricity_meter(
  p_property_id bigint,
  p_new_meter_number text,
  p_initial_day_reading numeric,
  p_initial_night_reading numeric,
  p_installed_at date,
  p_replacement_reason text
)
returns setof public.electricity_meters
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_email text;
  v_number text;
  v_reason text;
  v_day numeric(12, 3);
  v_night numeric(12, 3);
  v_installed date;
  v_today date;
  v_old public.electricity_meters%rowtype;
  v_new public.electricity_meters%rowtype;
begin
  v_email := nullif(btrim(auth.email()), '');
  if v_email is null then
    raise exception 'Not authorized.';
  end if;

  if not public.has_staff_role('администрация')
     and not public.has_staff_role('инженер') then
    raise exception 'Not authorized.';
  end if;

  if p_property_id is null then
    raise exception 'Property not found.';
  end if;

  perform 1
  from public.properties as p
  where p.id = p_property_id
  for update;

  if not found then
    raise exception 'Property not found.';
  end if;

  v_reason := btrim(coalesce(p_replacement_reason, ''));
  if v_reason = '' then
    raise exception 'Replacement reason is required.';
  end if;

  v_number := btrim(coalesce(p_new_meter_number, ''));
  if v_number = '' then
    raise exception 'Meter number is required.';
  end if;

  if p_initial_day_reading is null or p_initial_day_reading < 0
     or p_initial_night_reading is null or p_initial_night_reading < 0 then
    raise exception 'Initial reading cannot be negative.';
  end if;
  v_day := round(p_initial_day_reading, 3);
  v_night := round(p_initial_night_reading, 3);

  v_today := (now() at time zone 'Europe/Sofia')::date;
  v_installed := coalesce(p_installed_at, v_today);

  if v_installed > v_today then
    raise exception 'Meter installation date cannot be in the future.';
  end if;

  select *
    into v_old
  from public.electricity_meters as m
  where m.property_id = p_property_id
    and m.retired_at is null
  order by m.installed_at desc, m.created_at desc
  limit 1
  for update;

  if not found then
    raise exception 'No active electricity meter assigned.';
  end if;

  if v_installed < v_old.installed_at then
    raise exception 'New meter installation date cannot be earlier than the old meter installation date.';
  end if;

  if exists (
    select 1
    from public.electricity_meters as m
    where m.meter_number = v_number
  ) then
    raise exception 'Meter number is already in use.';
  end if;

  update public.electricity_meters as m
  set
    retired_at = v_installed,
    replacement_reason = v_reason
  where m.id = v_old.id;

  insert into public.electricity_meters (
    property_id,
    meter_number,
    initial_day_reading,
    initial_night_reading,
    installed_at,
    assigned_by_email,
    opening_confirmed_at,
    billing_subject
  )
  values (
    p_property_id,
    v_number,
    v_day,
    v_night,
    v_installed,
    v_email,
    now(),
    coalesce(v_old.billing_subject, 'natural')
  )
  returning * into v_new;

  perform public.register_electricity_opening_reading(
    p_property_id,
    v_day,
    v_night,
    v_installed,
    'meter_replacement',
    gen_random_uuid(),
    v_new.id
  );

  return query
  select m.*
  from public.electricity_meters as m
  where m.id = v_new.id;
end;
$fn$;

revoke all on function public.replace_electricity_meter(bigint, text, numeric, numeric, date, text)
  from public, anon;
grant execute on function public.replace_electricity_meter(bigint, text, numeric, numeric, date, text)
  to authenticated;

DROP FUNCTION IF EXISTS public.submit_electricity_reading(bigint, numeric, numeric, date, uuid);
DROP FUNCTION IF EXISTS public.submit_electricity_reading(bigint, numeric, numeric, date, uuid, uuid);

CREATE OR REPLACE FUNCTION public.submit_electricity_reading(
  p_property_id bigint,
  p_day_reading numeric,
  p_night_reading numeric,
  p_reading_date date,
  p_idempotency_key uuid,
  p_meter_id uuid DEFAULT NULL::uuid
)
RETURNS TABLE(
  day_reading_id bigint,
  night_reading_id bigint,
  property_id bigint,
  reading_date date,
  previous_day numeric,
  current_day numeric,
  consumption_day numeric,
  previous_night numeric,
  current_night numeric,
  consumption_night numeric,
  submitted_source text,
  day_tariff_eur_per_kwh numeric,
  night_tariff_eur_per_kwh numeric,
  day_amount_eur numeric,
  night_amount_eur numeric,
  total_amount_eur numeric,
  charge_created boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $BODY$
declare
  v_email text;
  v_mode text;
  v_is_owner boolean;
  v_is_el_staff boolean;
  v_via text;
  v_day numeric(12, 3);
  v_night numeric(12, 3);
  v_prev_day numeric;
  v_prev_night numeric;
  v_last_day public.meter_readings%rowtype;
  v_last_night public.meter_readings%rowtype;
  v_existing_day public.meter_readings%rowtype;
  v_existing_night public.meter_readings%rowtype;
  v_day_id bigint;
  v_night_id bigint;
  v_now timestamptz := now();
  v_meter public.electricity_meters%rowtype;
  v_meter_count integer;
  v_resolved record;
  v_version_id uuid;
  v_day_rate numeric;
  v_night_rate numeric;
  v_charge public.electricity_charges%rowtype;
  v_cons_day numeric;
  v_cons_night numeric;
  v_day_amt numeric(12, 2);
  v_night_amt numeric(12, 2);
  v_total numeric(12, 2);
  v_charge_created boolean := false;
  v_billing_path text;
begin
  perform public.assert_building_module_workplace_ready('electricity');

  v_email := nullif(btrim(auth.email()), '');
  if v_email is null then
    raise exception 'Not authorized.';
  end if;

  if p_idempotency_key is null then
    raise exception 'Idempotency key is required.';
  end if;

  if p_property_id is null then
    raise exception 'Property not found.';
  end if;

  if p_reading_date is null then
    raise exception 'Reading date is required.';
  end if;

  if p_day_reading is null or p_night_reading is null then
    raise exception 'Current reading is required.';
  end if;

  v_day := round(p_day_reading, 3);
  v_night := round(p_night_reading, 3);

  if v_day < 0 or v_night < 0 then
    raise exception 'Current reading cannot be negative.';
  end if;

  if p_reading_date > (now() at time zone 'Europe/Sofia')::date then
    raise exception 'Reading date cannot be in the future.';
  end if;

  select coalesce(nullif(btrim(bs.electricity_mode), ''), 'owner_and_staff')
    into v_mode
  from public.building_settings as bs
  where bs.id = 1;

  if v_mode is null then
    v_mode := 'owner_and_staff';
  end if;

  v_is_owner := public.owns_property(p_property_id);
  v_is_el_staff :=
    public.has_staff_role('администрация')
    or public.has_staff_role('инженер');

  if v_mode = 'disabled' then
    raise exception 'Electricity readings are disabled.';
  elsif v_mode = 'staff_only' then
    if not v_is_el_staff then
      raise exception 'Not authorized.';
    end if;
    v_via := 'staff';
  elsif v_mode = 'owner_and_staff' then
    if v_is_el_staff then
      v_via := 'staff';
    elsif v_is_owner then
      v_via := 'owner';
    elsif public.guest_has_action(p_property_id, 'electricity.submit_readings') then
      v_via := 'guest';
    else
      raise exception 'Not authorized.';
    end if;
  else
    raise exception 'Not authorized.';
  end if;

  perform 1
  from public.properties as p
  where p.id = p_property_id
  for update;

  if not found then
    raise exception 'Property not found.';
  end if;

  -- Resolve physical meter (day/night are registers on this row).
  if p_meter_id is not null then
    select m.*
      into v_meter
    from public.electricity_meters as m
    where m.id = p_meter_id
      and m.property_id = p_property_id
      and m.retired_at is null
    for update;

    if not found then
      raise exception 'Electricity meter not found for property.';
    end if;
  else
    select count(*)::integer
      into v_meter_count
    from public.electricity_meters as m
    where m.property_id = p_property_id
      and m.retired_at is null;

    if v_meter_count = 0 then
      raise exception 'Electricity meter is not assigned.';
    end if;

    if v_meter_count > 1 then
      raise exception 'Multiple active electricity meters; meter_id is required.';
    end if;

    select m.*
      into v_meter
    from public.electricity_meters as m
    where m.property_id = p_property_id
      and m.retired_at is null
    for update;
  end if;

  if p_reading_date < v_meter.installed_at then
    raise exception 'Reading date cannot be earlier than meter installation date.';
  end if;

  -- Idempotency BEFORE live tariff resolve (never reprice old ops).
  select d.*
    into v_existing_day
  from public.meter_readings as d
  where d.idempotency_key = p_idempotency_key
    and d.meter_type = 'electricity_day';

  select n.*
    into v_existing_night
  from public.meter_readings as n
  where n.idempotency_key = p_idempotency_key
    and n.meter_type = 'electricity_night';

  if v_existing_day.id is not null or v_existing_night.id is not null then
    if v_existing_day.id is null or v_existing_night.id is null
       or v_existing_day.property_id is distinct from p_property_id
       or v_existing_night.property_id is distinct from p_property_id
       or v_existing_day.value is distinct from v_day
       or v_existing_night.value is distinct from v_night
       or v_existing_day.reading_date is distinct from p_reading_date
       or v_existing_night.reading_date is distinct from p_reading_date
       or (p_meter_id is not null and (
            v_existing_day.electricity_meter_id is distinct from p_meter_id
            or v_existing_night.electricity_meter_id is distinct from p_meter_id
          )) then
      raise exception 'Idempotency key conflict.';
    end if;

    select c.*
      into v_charge
    from public.electricity_charges as c
    where c.idempotency_key = p_idempotency_key;

    if v_charge.id is null then
      select b.previous_value
        into v_prev_day
      from public.electricity_register_baseline(v_existing_day.id) as b;
      select b.previous_value
        into v_prev_night
      from public.electricity_register_baseline(v_existing_night.id) as b;
      if v_prev_day is null then
        v_prev_day := v_existing_day.value;
      end if;
      if v_prev_night is null then
        v_prev_night := v_existing_night.value;
      end if;
      return query
      select
        v_existing_day.id,
        v_existing_night.id,
        p_property_id,
        p_reading_date,
        v_prev_day,
        v_existing_day.value,
        v_existing_day.value - v_prev_day,
        v_prev_night,
        v_existing_night.value,
        v_existing_night.value - v_prev_night,
        coalesce(v_existing_day.submitted_source, v_via),
        null::numeric,
        null::numeric,
        null::numeric,
        null::numeric,
        null::numeric,
        false;
      return;
    end if;

    v_charge_created := exists (
      select 1
      from public.electricity_ledger as l
      where l.charge_id = v_charge.id
        and l.kind = 'charge'
    );

    return query
    select
      v_existing_day.id,
      v_existing_night.id,
      p_property_id,
      p_reading_date,
      v_charge.previous_day,
      v_charge.current_day,
      v_charge.consumption_day,
      v_charge.previous_night,
      v_charge.current_night,
      v_charge.consumption_night,
      coalesce(v_existing_day.submitted_source, v_via),
      v_charge.day_tariff_eur_per_kwh,
      v_charge.night_tariff_eur_per_kwh,
      v_charge.day_amount_eur,
      v_charge.night_amount_eur,
      v_charge.total_amount_eur,
      v_charge_created;
    return;
  end if;

  -- Deterministic previous baselines per physical meter + register.
  select r.*
    into v_last_day
  from public.meter_readings as r
  where r.property_id = p_property_id
    and r.meter_type = 'electricity_day'
    and r.electricity_meter_id = v_meter.id
    and coalesce(r.status, 'active') = 'active'
  order by r.reading_date desc, r.value desc, r.created_at desc, r.id desc
  limit 1
  for update;

  select r.*
    into v_last_night
  from public.meter_readings as r
  where r.property_id = p_property_id
    and r.meter_type = 'electricity_night'
    and r.electricity_meter_id = v_meter.id
    and coalesce(r.status, 'active') = 'active'
  order by r.reading_date desc, r.value desc, r.created_at desc, r.id desc
  limit 1
  for update;

  if v_last_day.id is null then
    v_prev_day := v_meter.initial_day_reading;
  else
    v_prev_day := v_last_day.value;
  end if;

  if v_last_night.id is null then
    v_prev_night := v_meter.initial_night_reading;
  else
    v_prev_night := v_last_night.value;
  end if;

  if v_last_day.reading_date is not null and p_reading_date < v_last_day.reading_date then
    raise exception 'Reading date cannot be earlier than previous reading.';
  end if;

  if v_last_night.reading_date is not null and p_reading_date < v_last_night.reading_date then
    raise exception 'Reading date cannot be earlier than previous reading.';
  end if;

  if v_day < v_prev_day then
    raise exception 'Current reading cannot be lower than previous.';
  end if;

  if v_night < v_prev_night then
    raise exception 'Current reading cannot be lower than previous.';
  end if;

  -- Payer type as of reading date (historical links must not fake current).
  v_billing_path := public.electricity_billing_path(v_meter.id, p_property_id, p_reading_date);

  if v_billing_path = 'legal' then
    -- Legal, mixed, and unknown apartments store the reading only.
    -- The general natural-person tariff is not applied and no debt is posted.
    insert into public.meter_readings (
      property_id, meter_type, value, reading_date, submitted_by, submitted_source,
      idempotency_key, electricity_meter_id, created_at
    ) values (
      p_property_id, 'electricity_day', v_day, p_reading_date, v_email, v_via,
      p_idempotency_key, v_meter.id, v_now
    )
    returning id into v_day_id;

    insert into public.meter_readings (
      property_id, meter_type, value, reading_date, submitted_by, submitted_source,
      idempotency_key, electricity_meter_id, created_at
    ) values (
      p_property_id, 'electricity_night', v_night, p_reading_date, v_email, v_via,
      p_idempotency_key, v_meter.id, v_now
    )
    returning id into v_night_id;

    return query
    select
      v_day_id,
      v_night_id,
      p_property_id,
      p_reading_date,
      v_prev_day,
      v_day,
      v_day - v_prev_day,
      v_prev_night,
      v_night,
      v_night - v_prev_night,
      v_via,
      null::numeric,
      null::numeric,
      null::numeric,
      null::numeric,
      null::numeric,
      false;
    return;
  end if;

  -- Resolve Core tariff only for NEW natural-person operations.
  select r.* into v_resolved
  from public.resolve_utility_tariff('electricity', p_reading_date) as r;

  v_version_id := v_resolved.tariff_version_id;
  v_day_rate := (v_resolved.rates ->> 'day')::numeric;
  v_night_rate := (v_resolved.rates ->> 'night')::numeric;

  insert into public.meter_readings (
    property_id,
    meter_type,
    value,
    reading_date,
    submitted_by,
    submitted_source,
    idempotency_key,
    electricity_meter_id,
    created_at
  )
  values (
    p_property_id,
    'electricity_day',
    v_day,
    p_reading_date,
    v_email,
    v_via,
    p_idempotency_key,
    v_meter.id,
    v_now
  )
  returning id into v_day_id;

  insert into public.meter_readings (
    property_id,
    meter_type,
    value,
    reading_date,
    submitted_by,
    submitted_source,
    idempotency_key,
    electricity_meter_id,
    created_at
  )
  values (
    p_property_id,
    'electricity_night',
    v_night,
    p_reading_date,
    v_email,
    v_via,
    p_idempotency_key,
    v_meter.id,
    v_now
  )
  returning id into v_night_id;

  v_cons_day := v_day - v_prev_day;
  v_cons_night := v_night - v_prev_night;
  v_day_amt := round(v_cons_day * v_day_rate, 2);
  v_night_amt := round(v_cons_night * v_night_rate, 2);
  v_total := v_day_amt + v_night_amt;

  insert into public.electricity_charges (
    property_id,
    day_reading_id,
    night_reading_id,
    reading_date,
    previous_day,
    current_day,
    previous_night,
    current_night,
    tariff_id,
    tariff_version_id,
    day_tariff_eur_per_kwh,
    night_tariff_eur_per_kwh,
    recorded_by_email,
    idempotency_key
  )
  values (
    p_property_id,
    v_day_id,
    v_night_id,
    p_reading_date,
    v_prev_day,
    v_day,
    v_prev_night,
    v_night,
    null,
    v_version_id,
    v_day_rate,
    v_night_rate,
    v_email,
    p_idempotency_key
  )
  returning * into v_charge;

  if v_charge.total_amount_eur > 0 then
    insert into public.electricity_ledger (
      property_id,
      charge_id,
      kind,
      amount_eur,
      note,
      recorded_by_email,
      idempotency_key
    )
    values (
      p_property_id,
      v_charge.id,
      'charge',
      v_charge.total_amount_eur,
      null,
      v_email,
      p_idempotency_key
    );
    v_charge_created := true;
  end if;

  return query
  select
    v_day_id,
    v_night_id,
    p_property_id,
    p_reading_date,
    v_charge.previous_day,
    v_charge.current_day,
    v_charge.consumption_day,
    v_charge.previous_night,
    v_charge.current_night,
    v_charge.consumption_night,
    v_via,
    v_charge.day_tariff_eur_per_kwh,
    v_charge.night_tariff_eur_per_kwh,
    v_charge.day_amount_eur,
    v_charge.night_amount_eur,
    v_charge.total_amount_eur,
    v_charge_created;
end;
$BODY$;

REVOKE ALL ON FUNCTION public.submit_electricity_reading(bigint, numeric, numeric, date, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_electricity_reading(bigint, numeric, numeric, date, uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_electricity_reading(bigint, numeric, numeric, date, uuid, uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 3) Pending list / quote / confirm — composition as of reading_date
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_pending_electricity_readings()
RETURNS TABLE(
  day_reading_id bigint,
  night_reading_id bigint,
  property_id bigint,
  apartment_number text,
  meter_number text,
  reading_date date,
  previous_day numeric,
  previous_day_date date,
  current_day numeric,
  previous_night numeric,
  previous_night_date date,
  current_night numeric,
  consumption_day numeric,
  consumption_night numeric,
  composition text,
  block_reason text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $BODY$
begin
  if nullif(btrim(auth.email()), '') is null then
    raise exception 'Not authorized.';
  end if;
  if not public.has_staff_role('администрация')
     and not public.has_staff_role('инженер')
     and not public.has_staff_role('бухгалтер') then
    raise exception 'Not authorized.';
  end if;

  return query
  select
    d.id,
    n.id,
    d.property_id,
    p.apartment_number,
    m.meter_number,
    d.reading_date,
    day_base.previous_value,
    day_base.previous_date,
    d.value,
    night_base.previous_value,
    night_base.previous_date,
    n.value,
    d.value - day_base.previous_value,
    n.value - night_base.previous_value,
    public.electricity_billing_path(d.electricity_meter_id, d.property_id, d.reading_date),
    case public.electricity_billing_path(d.electricity_meter_id, d.property_id, d.reading_date)
      when 'legal' then null
      else 'not_legal'
    end
  from public.meter_readings as d
  join public.meter_readings as n
    on n.idempotency_key = d.idempotency_key
   and n.meter_type = 'electricity_night'
   and n.property_id = d.property_id
   and n.electricity_meter_id is not distinct from d.electricity_meter_id
  join public.properties as p
    on p.id = d.property_id
  left join public.electricity_meters as m
    on m.id = d.electricity_meter_id
  cross join lateral public.electricity_register_baseline(d.id) as day_base
  cross join lateral public.electricity_register_baseline(n.id) as night_base
  where d.meter_type = 'electricity_day'
    and coalesce(d.status, 'active') = 'active'
    and coalesce(n.status, 'active') = 'active'
    and coalesce(d.reading_kind, 'operational') is distinct from 'opening'
    and coalesce(n.reading_kind, 'operational') is distinct from 'opening'
    and not exists (
      select 1
      from public.electricity_charges as c
      where c.day_reading_id = d.id
         or c.night_reading_id = n.id
    )
  order by d.reading_date, p.apartment_number, d.id;
end;
$BODY$;

CREATE OR REPLACE FUNCTION public.quote_electricity_legal_charge(
  p_day_reading_id bigint,
  p_night_reading_id bigint,
  p_day_rate numeric,
  p_night_rate numeric
)
RETURNS TABLE(
  consumption_day numeric,
  consumption_night numeric,
  day_amount_eur numeric,
  night_amount_eur numeric,
  total_amount_eur numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $BODY$
declare
  v_day public.meter_readings%rowtype;
  v_night public.meter_readings%rowtype;
  v_prev_day numeric;
  v_prev_night numeric;
  v_day_rate numeric;
  v_night_rate numeric;
  v_billing_path text;
  v_charge public.electricity_charges%rowtype;
begin
  perform public.assert_building_module_workplace_ready('electricity');

  if nullif(btrim(auth.email()), '') is null then
    raise exception 'Not authorized.';
  end if;
  if not public.has_staff_role('администрация')
     and not public.has_staff_role('инженер') then
    raise exception 'Not authorized.';
  end if;

  v_day_rate := public.electricity_assert_rate(p_day_rate);
  v_night_rate := public.electricity_assert_rate(p_night_rate);

  select r.* into v_day from public.meter_readings as r where r.id = p_day_reading_id;
  select r.* into v_night from public.meter_readings as r where r.id = p_night_reading_id;
  if v_day.id is null or v_night.id is null
     or v_day.meter_type is distinct from 'electricity_day'
     or v_night.meter_type is distinct from 'electricity_night'
     or v_day.property_id is distinct from v_night.property_id
     or v_day.electricity_meter_id is distinct from v_night.electricity_meter_id
     or v_day.idempotency_key is distinct from v_night.idempotency_key then
    raise exception 'electricity: readings are not a pair' using errcode = '22023';
  end if;

  select c.*
    into v_charge
  from public.electricity_charges as c
  where c.day_reading_id = v_day.id
     or c.night_reading_id = v_night.id
  limit 1;
  if v_charge.id is not null then
    consumption_day := v_charge.consumption_day;
    consumption_night := v_charge.consumption_night;
    day_amount_eur := v_charge.day_amount_eur;
    night_amount_eur := v_charge.night_amount_eur;
    total_amount_eur := v_charge.total_amount_eur;
    return next;
    return;
  end if;

  v_billing_path := public.electricity_billing_path(v_day.electricity_meter_id, v_day.property_id, v_day.reading_date);
  if v_billing_path is distinct from 'legal' then
    raise exception 'electricity: legal-entity calculation does not apply'
      using errcode = '22023';
  end if;

  select b.previous_value into v_prev_day
  from public.electricity_register_baseline(v_day.id) as b;
  select b.previous_value into v_prev_night
  from public.electricity_register_baseline(v_night.id) as b;

  consumption_day := v_day.value - v_prev_day;
  consumption_night := v_night.value - v_prev_night;
  day_amount_eur := round(consumption_day * v_day_rate, 2);
  night_amount_eur := round(consumption_night * v_night_rate, 2);
  total_amount_eur := day_amount_eur + night_amount_eur;
  return next;
end;
$BODY$;

CREATE OR REPLACE FUNCTION public.confirm_electricity_legal_charge(
  p_day_reading_id bigint,
  p_night_reading_id bigint,
  p_day_rate numeric,
  p_night_rate numeric,
  p_idempotency_key uuid
)
RETURNS TABLE(
  charge_id uuid,
  property_id bigint,
  day_reading_id bigint,
  night_reading_id bigint,
  day_tariff_eur_per_kwh numeric,
  night_tariff_eur_per_kwh numeric,
  day_amount_eur numeric,
  night_amount_eur numeric,
  total_amount_eur numeric,
  charge_created boolean,
  recorded_by_email text,
  confirmed_at timestamp with time zone
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $BODY$
declare
  v_email text;
  v_day public.meter_readings%rowtype;
  v_night public.meter_readings%rowtype;
  v_charge public.electricity_charges%rowtype;
  v_prev_day numeric;
  v_prev_night numeric;
  v_day_rate numeric;
  v_night_rate numeric;
  v_billing_path text;
  v_inserted boolean := false;
begin
  perform public.assert_building_module_workplace_ready('electricity');

  v_email := nullif(btrim(auth.email()), '');
  if v_email is null then
    raise exception 'Not authorized.';
  end if;
  if not public.has_staff_role('администрация')
     and not public.has_staff_role('инженер') then
    raise exception 'Not authorized.';
  end if;
  if p_idempotency_key is null then
    raise exception 'Idempotency key is required.';
  end if;

  v_day_rate := public.electricity_assert_rate(p_day_rate);
  v_night_rate := public.electricity_assert_rate(p_night_rate);

  select r.*
    into v_day
  from public.meter_readings as r
  where r.id = p_day_reading_id
  for update;
  select r.*
    into v_night
  from public.meter_readings as r
  where r.id = p_night_reading_id
  for update;

  if v_day.id is null or v_night.id is null
     or v_day.meter_type is distinct from 'electricity_day'
     or v_night.meter_type is distinct from 'electricity_night'
     or v_day.property_id is distinct from v_night.property_id
     or v_day.electricity_meter_id is distinct from v_night.electricity_meter_id
     or v_day.reading_date is distinct from v_night.reading_date
     or v_day.idempotency_key is distinct from v_night.idempotency_key then
    raise exception 'electricity: readings are not a pair' using errcode = '22023';
  end if;
  if coalesce(v_day.status, 'active') is distinct from 'active'
     or coalesce(v_night.status, 'active') is distinct from 'active' then
    raise exception 'reading is not active' using errcode = '22023';
  end if;
  if v_day.reading_kind = 'opening' or v_night.reading_kind = 'opening' then
    raise exception 'electricity: opening readings are not charged here'
      using errcode = '22023';
  end if;

  perform 1
  from public.properties as p
  where p.id = v_day.property_id
  for update;

  select c.*
    into v_charge
  from public.electricity_charges as c
  where c.day_reading_id = v_day.id
     or c.night_reading_id = v_night.id
  for update;

  if v_charge.id is not null then
    if v_charge.day_tariff_eur_per_kwh is distinct from v_day_rate
       or v_charge.night_tariff_eur_per_kwh is distinct from v_night_rate then
      raise exception 'electricity: confirmed rates cannot be changed'
        using errcode = '55000';
    end if;
    return query
    select
      v_charge.id,
      v_charge.property_id,
      v_charge.day_reading_id,
      v_charge.night_reading_id,
      v_charge.day_tariff_eur_per_kwh,
      v_charge.night_tariff_eur_per_kwh,
      v_charge.day_amount_eur,
      v_charge.night_amount_eur,
      v_charge.total_amount_eur,
      false,
      v_charge.recorded_by_email,
      v_charge.created_at;
    return;
  end if;

  v_billing_path := public.electricity_billing_path(v_day.electricity_meter_id, v_day.property_id, v_day.reading_date);
  if v_billing_path is distinct from 'legal' then
    raise exception 'electricity: legal-entity calculation does not apply'
      using errcode = '22023';
  end if;

  select b.previous_value into v_prev_day
  from public.electricity_register_baseline(v_day.id) as b;
  select b.previous_value into v_prev_night
  from public.electricity_register_baseline(v_night.id) as b;
  if v_day.value < v_prev_day or v_night.value < v_prev_night then
    raise exception 'Current reading cannot be lower than previous.';
  end if;

  begin
    insert into public.electricity_charges (
      property_id,
      day_reading_id,
      night_reading_id,
      reading_date,
      previous_day,
      current_day,
      previous_night,
      current_night,
      tariff_id,
      tariff_version_id,
      day_tariff_eur_per_kwh,
      night_tariff_eur_per_kwh,
      recorded_by_email,
      idempotency_key,
      calculation_basis
    ) values (
      v_day.property_id,
      v_day.id,
      v_night.id,
      v_day.reading_date,
      v_prev_day,
      v_day.value,
      v_prev_night,
      v_night.value,
      null,
      null,
      v_day_rate,
      v_night_rate,
      v_email,
      p_idempotency_key,
      'legal_reading'
    )
    returning * into v_charge;
    v_inserted := true;
  exception
    when unique_violation then
      select c.*
        into v_charge
      from public.electricity_charges as c
      where c.day_reading_id = v_day.id
         or c.night_reading_id = v_night.id
      limit 1;
      if v_charge.id is null then
        raise;
      end if;
      if v_charge.day_tariff_eur_per_kwh is distinct from v_day_rate
         or v_charge.night_tariff_eur_per_kwh is distinct from v_night_rate then
        raise exception 'electricity: confirmed rates cannot be changed'
          using errcode = '55000';
      end if;
  end;

  if v_inserted and v_charge.total_amount_eur > 0 then
    insert into public.electricity_ledger (
      property_id,
      charge_id,
      kind,
      amount_eur,
      note,
      recorded_by_email,
      idempotency_key
    ) values (
      v_charge.property_id,
      v_charge.id,
      'charge',
      v_charge.total_amount_eur,
      null,
      v_email,
      p_idempotency_key
    );
  end if;

  return query
  select
    v_charge.id,
    v_charge.property_id,
    v_charge.day_reading_id,
    v_charge.night_reading_id,
    v_charge.day_tariff_eur_per_kwh,
    v_charge.night_tariff_eur_per_kwh,
    v_charge.day_amount_eur,
    v_charge.night_amount_eur,
    v_charge.total_amount_eur,
    v_inserted and v_charge.total_amount_eur > 0,
    v_charge.recorded_by_email,
    v_charge.created_at;
end;
$BODY$;

-- New meters: if billing_subject omitted, seed from ownership composition.
alter table public.electricity_meters
  alter column billing_subject drop default;

create or replace function public.electricity_meters_billing_subject_bi()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_comp text;
begin
  if new.billing_subject is null then
    v_comp := public.property_ownership_composition(new.property_id, null);
    if v_comp = 'legal' then
      new.billing_subject := 'legal';
    else
      new.billing_subject := 'natural';
    end if;
  end if;
  return new;
end;
$fn$;

drop trigger if exists electricity_meters_billing_subject_bi_trg on public.electricity_meters;
create trigger electricity_meters_billing_subject_bi_trg
  before insert on public.electricity_meters
  for each row
  execute function public.electricity_meters_billing_subject_bi();
