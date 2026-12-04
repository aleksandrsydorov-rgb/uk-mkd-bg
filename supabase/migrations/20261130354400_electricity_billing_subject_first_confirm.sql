-- First staff confirm of electricity meter billing subject: reason optional.
-- Later changes require a non-empty reason. Track via billing_subject_confirmed_at.

alter table public.electricity_meters
  add column if not exists billing_subject_confirmed_at timestamptz;

comment on column public.electricity_meters.billing_subject_confirmed_at is
  'When staff first confirmed the meter billing subject. Null = seeded/default, not yet approved.';

create or replace function public.admin_set_electricity_meter_billing_subject(
  p_meter_id uuid,
  p_subject text,
  p_reason text default null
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
  v_first boolean;
  v_changed boolean;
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

  v_first := v_meter.billing_subject_confirmed_at is null;
  v_changed := v_meter.billing_subject is distinct from v_subject;

  if not v_first and not v_changed then
    return jsonb_build_object(
      'ok', true,
      'unchanged', true,
      'meter_id', v_meter.id,
      'billing_subject', v_meter.billing_subject,
      'billing_subject_confirmed_at', v_meter.billing_subject_confirmed_at
    );
  end if;

  if not v_first and v_changed and v_reason is null then
    raise exception 'electricity: billing_subject change reason required'
      using errcode = '22023';
  end if;

  if v_reason is null then
    v_reason := 'initial_confirm';
  end if;

  insert into public.electricity_meter_billing_subject_history (
    meter_id, property_id, from_subject, to_subject, reason, changed_by_email
  ) values (
    v_meter.id,
    v_meter.property_id,
    v_meter.billing_subject,
    v_subject,
    v_reason,
    v_email
  );

  update public.electricity_meters as m
     set billing_subject = v_subject,
         billing_subject_confirmed_at = coalesce(m.billing_subject_confirmed_at, now())
   where m.id = v_meter.id
  returning * into v_meter;

  return jsonb_build_object(
    'ok', true,
    'unchanged', false,
    'first_confirm', v_first,
    'meter_id', v_meter.id,
    'from_subject', case when v_changed then (
      select h.from_subject
      from public.electricity_meter_billing_subject_history as h
      where h.meter_id = v_meter.id
      order by h.id desc
      limit 1
    ) else v_meter.billing_subject end,
    'billing_subject', v_meter.billing_subject,
    'billing_subject_confirmed_at', v_meter.billing_subject_confirmed_at,
    'reason', v_reason
  );
end;
$fn$;

revoke all on function public.admin_set_electricity_meter_billing_subject(uuid, text, text)
  from public, anon;
grant execute on function public.admin_set_electricity_meter_billing_subject(uuid, text, text)
  to authenticated;
