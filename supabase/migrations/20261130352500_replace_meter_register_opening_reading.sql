-- Meter replace must journal initial readings (same as admin_confirm_*_opening).
-- Without this, history / readings register stay empty after engineer swap.

create or replace function public.replace_water_meter(
  p_property_id bigint,
  p_new_meter_number text,
  p_new_initial_reading numeric,
  p_reason text,
  p_installed_at date default ((now() at time zone 'Europe/Sofia'))::date
)
returns setof public.water_meters
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_email text;
  v_number text;
  v_reason text;
  v_installed date;
  v_today date;
  v_old public.water_meters%rowtype;
  v_new public.water_meters%rowtype;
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

  v_reason := btrim(coalesce(p_reason, ''));
  if v_reason = '' then
    raise exception 'Replacement reason is required.';
  end if;

  v_number := btrim(coalesce(p_new_meter_number, ''));
  if v_number = '' then
    raise exception 'Meter number is required.';
  end if;

  if p_new_initial_reading is null or p_new_initial_reading < 0 then
    raise exception 'Initial reading cannot be negative.';
  end if;

  v_today := (now() at time zone 'Europe/Sofia')::date;
  v_installed := coalesce(p_installed_at, v_today);

  if v_installed > v_today then
    raise exception 'Meter installation date cannot be in the future.';
  end if;

  select *
    into v_old
  from public.water_meters as m
  where m.property_id = p_property_id
    and m.retired_at is null
  order by m.installed_at desc, m.created_at desc
  limit 1
  for update;

  if not found then
    raise exception 'No active water meter assigned.';
  end if;

  if v_installed < v_old.installed_at then
    raise exception 'New meter installation date cannot be earlier than the old meter installation date.';
  end if;

  if exists (
    select 1
    from public.water_meters as m
    where m.meter_number = v_number
  ) then
    raise exception 'Meter number is already in use.';
  end if;

  update public.water_meters as m
  set
    retired_at = now(),
    replacement_reason = v_reason
  where m.id = v_old.id;

  insert into public.water_meters (
    property_id,
    meter_number,
    initial_reading,
    installed_at,
    assigned_by_email,
    opening_confirmed_at
  )
  values (
    p_property_id,
    v_number,
    p_new_initial_reading,
    v_installed,
    v_email,
    now()
  )
  returning * into v_new;

  perform public.register_water_opening_reading(
    p_property_id,
    p_new_initial_reading,
    v_installed,
    'meter_replacement',
    gen_random_uuid(),
    v_new.id
  );

  return query
  select m.*
  from public.water_meters as m
  where m.id = v_new.id;
end;
$fn$;

revoke all on function public.replace_water_meter(bigint, text, numeric, text, date) from public;
revoke execute on function public.replace_water_meter(bigint, text, numeric, text, date) from anon;
grant execute on function public.replace_water_meter(bigint, text, numeric, text, date) to authenticated;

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
set search_path = ''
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
    opening_confirmed_at
  )
  values (
    p_property_id,
    v_number,
    v_day,
    v_night,
    v_installed,
    v_email,
    now()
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
  from public;
revoke all on function public.replace_electricity_meter(bigint, text, numeric, numeric, date, text)
  from anon;
grant execute on function public.replace_electricity_meter(bigint, text, numeric, numeric, date, text)
  to authenticated;

-- Backfill opening journal rows for active meters that only have card initials.
insert into public.water_readings (
  property_id,
  meter_id,
  reading_date,
  previous_value,
  current_value,
  tariff_id,
  tariff_version_id,
  tariff_eur_per_m3,
  submitted_by_email,
  submitted_via,
  idempotency_key,
  status,
  reading_kind,
  source_reference
)
select
  m.property_id,
  m.id,
  m.installed_at,
  round(m.initial_reading::numeric, 3),
  round(m.initial_reading::numeric, 3),
  null,
  null,
  0,
  coalesce(nullif(btrim(m.assigned_by_email), ''), 'system'),
  'staff',
  gen_random_uuid(),
  'active',
  'opening',
  'meter_replacement_backfill'
from public.water_meters as m
where m.retired_at is null
  and m.initial_reading is not null
  and m.initial_reading >= 0
  and not exists (
    select 1
    from public.water_readings as r
    where r.meter_id = m.id
      and r.reading_kind = 'opening'
      and r.status = 'active'
  );

insert into public.meter_readings (
  property_id,
  meter_type,
  value,
  reading_date,
  submitted_by,
  submitted_source,
  idempotency_key,
  electricity_meter_id,
  status,
  reading_kind,
  source_reference
)
select
  m.property_id,
  v.meter_type,
  v.value,
  m.installed_at,
  coalesce(nullif(btrim(m.assigned_by_email), ''), 'system'),
  'staff',
  v.idempotency_key,
  m.id,
  'active',
  'opening',
  'meter_replacement_backfill'
from public.electricity_meters as m
cross join lateral (
  select
    'electricity_day'::text as meter_type,
    round(m.initial_day_reading::numeric, 3) as value,
    gen_random_uuid() as idempotency_key
  union all
  select
    'electricity_night'::text,
    round(m.initial_night_reading::numeric, 3),
    gen_random_uuid()
) as v
where m.retired_at is null
  and m.initial_day_reading is not null
  and m.initial_night_reading is not null
  and m.initial_day_reading >= 0
  and m.initial_night_reading >= 0
  and not exists (
    select 1
    from public.meter_readings as r
    where r.electricity_meter_id = m.id
      and r.reading_kind = 'opening'
      and r.status = 'active'
  );

update public.water_meters as m
set opening_confirmed_at = coalesce(m.opening_confirmed_at, now())
where m.retired_at is null
  and m.opening_confirmed_at is null
  and exists (
    select 1
    from public.water_readings as r
    where r.meter_id = m.id
      and r.reading_kind = 'opening'
      and r.status = 'active'
  );

update public.electricity_meters as m
set opening_confirmed_at = coalesce(m.opening_confirmed_at, now())
where m.retired_at is null
  and m.opening_confirmed_at is null
  and exists (
    select 1
    from public.meter_readings as r
    where r.electricity_meter_id = m.id
      and r.reading_kind = 'opening'
      and r.status = 'active'
  );
