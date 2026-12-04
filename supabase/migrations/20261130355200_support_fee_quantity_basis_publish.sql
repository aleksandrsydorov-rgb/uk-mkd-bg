-- Wire quantity_basis through publish, first-run activation, and list RPCs.

begin;

-- ---------------------------------------------------------------------------
-- publish_tariff_version: optional p_quantity_basis (support_fee only)
-- ---------------------------------------------------------------------------

drop function if exists public.publish_tariff_version(
  uuid, jsonb, text, text, uuid, integer, date, text, date, uuid
);

create or replace function public.publish_tariff_version(
  p_tariff_id uuid,
  p_rates jsonb,
  p_basis_type text,
  p_basis_note text,
  p_idempotency_key uuid,
  p_application_year integer default null,
  p_valid_from date default null,
  p_basis_reference text default null,
  p_basis_date date default null,
  p_decision_id uuid default null,
  p_quantity_basis text default null
)
returns table (
  version_id uuid,
  tariff_id uuid,
  valid_from date,
  status text,
  rates jsonb,
  published_at timestamptz
)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_cat public.tariff_catalog;
  v_today date := public.tariff_sofia_today();
  v_valid_from date;
  v_basis_type text;
  v_note text;
  v_fingerprint text;
  v_existing public.tariff_versions;
  v_version_id uuid;
  v_key text;
  v_rate numeric;
  v_natural jsonb;
  v_legal jsonb;
  v_kind text;
  v_module_enabled boolean;
  v_min_year integer;
  v_keys text[];
  v_year_now integer;
  v_has_current boolean;
  v_quantity_basis text;
begin
  if auth.uid() is null then
    raise exception 'publish_tariff_version: not authenticated' using errcode = '28000';
  end if;
  if p_tariff_id is null or p_idempotency_key is null then
    raise exception 'publish_tariff_version: tariff and idempotency key required'
      using errcode = '22023';
  end if;

  select c.* into v_cat from public.tariff_catalog as c where c.id = p_tariff_id for update;
  if not found then
    raise exception 'publish_tariff_version: tariff not found' using errcode = 'P0002';
  end if;
  if v_cat.active is not true then
    raise exception 'publish_tariff_version: tariff inactive' using errcode = '22023';
  end if;
  if not public.tariff_can_publish(v_cat.module_key) then
    raise exception 'publish_tariff_version: not allowed' using errcode = '42501';
  end if;

  select coalesce(bm.enabled, false) into v_module_enabled
  from public.building_modules as bm where bm.module_key = v_cat.module_key;
  if v_module_enabled is not true then
    raise exception 'publish_tariff_version: module disabled' using errcode = '42501';
  end if;

  v_basis_type := btrim(coalesce(p_basis_type, ''));
  v_note := btrim(coalesce(p_basis_note, ''));

  if v_cat.module_key = 'support_fee' then
    v_quantity_basis := public.support_fee_normalize_quantity_basis(p_quantity_basis);
  else
    if nullif(btrim(coalesce(p_quantity_basis, '')), '') is not null then
      raise exception 'publish_tariff_version: quantity_basis only allowed for support_fee'
        using errcode = '22023';
    end if;
    v_quantity_basis := null;
  end if;

  if v_cat.application_basis = 'billing_year' then
    if p_application_year is null then
      raise exception 'publish_tariff_version: application year required' using errcode = '22023';
    end if;

    v_year_now := extract(year from v_today)::int;
    select exists (
      select 1
      from public.tariff_versions as tv
      where tv.tariff_id = v_cat.id
        and tv.status = 'published'
        and tv.cancelled_at is null
        and tv.valid_from <= v_today
    ) into v_has_current;

    if v_cat.module_key in ('support_fee', 'capital_repair') then
      if p_valid_from is not null then
        if not v_has_current then
          raise exception
            'publish_tariff_version: % amendment requires an existing tariff',
            v_cat.module_key
            using errcode = '22023';
        end if;
        if p_application_year is distinct from v_year_now then
          raise exception
            'publish_tariff_version: % amendment year must be current year',
            v_cat.module_key
            using errcode = '22023';
        end if;
        if p_valid_from < v_today then
          raise exception 'publish_tariff_version: past valid_from not allowed'
            using errcode = '22023';
        end if;
        v_valid_from := p_valid_from;
      elsif not v_has_current then
        if p_application_year < v_year_now or p_application_year > v_year_now + 1 then
          raise exception
            'publish_tariff_version: % activation year must be % or %',
            v_cat.module_key, v_year_now, v_year_now + 1
            using errcode = '22023';
        end if;
        v_valid_from := make_date(p_application_year, 1, 1);
      else
        if p_application_year is distinct from v_year_now + 1 then
          raise exception
            'publish_tariff_version: planned % tariff must be next calendar year (%)',
            v_cat.module_key, v_year_now + 1
            using errcode = '22023';
        end if;
        v_valid_from := make_date(p_application_year, 1, 1);
      end if;
    else
      v_min_year := v_year_now + 1;
      if p_application_year < v_min_year then
        raise exception 'publish_tariff_version: application year must be % or later', v_min_year
          using errcode = '22023';
      end if;
      if p_application_year > v_year_now + 1 then
        raise exception
          'publish_tariff_version: application year cannot be beyond next calendar year'
          using errcode = '22023';
      end if;
      v_valid_from := make_date(p_application_year, 1, 1);
    end if;

    if v_basis_type not in ('general_meeting', 'external_decision') then
      raise exception 'publish_tariff_version: invalid Support basis_type' using errcode = '22023';
    end if;
    if v_basis_type = 'general_meeting' and p_decision_id is null then
      raise exception 'publish_tariff_version: decision_id required for general_meeting'
        using errcode = '22023';
    end if;
    if v_basis_type = 'external_decision'
       and nullif(btrim(coalesce(p_basis_reference, '')), '') is null then
      raise exception 'publish_tariff_version: basis_reference required for external_decision'
        using errcode = '22023';
    end if;
    if p_basis_date is null then
      raise exception 'publish_tariff_version: basis_date required for Support' using errcode = '22023';
    end if;
  else
    if p_valid_from is null then
      raise exception 'publish_tariff_version: valid_from required' using errcode = '22023';
    end if;
    if p_valid_from < v_today then
      raise exception 'publish_tariff_version: past valid_from not allowed' using errcode = '22023';
    end if;
    v_valid_from := p_valid_from;
    if v_basis_type not in ('supplier_notice', 'invoice', 'other') then
      raise exception 'publish_tariff_version: invalid utility basis_type' using errcode = '22023';
    end if;
    if nullif(btrim(coalesce(p_basis_reference, '')), '') is null then
      raise exception 'publish_tariff_version: basis_reference required' using errcode = '22023';
    end if;
  end if;

  if p_rates is null or jsonb_typeof(p_rates) <> 'object' then
    raise exception 'publish_tariff_version: rates object required' using errcode = '22023';
  end if;

  if p_rates ? 'natural' or p_rates ? 'legal' then
    v_natural := coalesce(p_rates -> 'natural', '{}'::jsonb);
    v_legal := coalesce(p_rates -> 'legal', v_natural);
  else
    v_natural := p_rates;
    v_legal := p_rates;
  end if;

  foreach v_kind in array array['natural', 'legal'] loop
    select array_agg(k order by k) into v_keys
    from jsonb_object_keys(case when v_kind = 'natural' then v_natural else v_legal end) as k;

    if v_keys is distinct from (
      select array_agg(x order by x) from unnest(v_cat.component_keys) as x
    ) then
      raise exception 'publish_tariff_version: component keys must match catalog exactly (% )', v_kind
        using errcode = '22023';
    end if;

    foreach v_key in array v_cat.component_keys loop
      begin
        v_rate := case when v_kind = 'natural'
          then (v_natural ->> v_key)::numeric
          else (v_legal ->> v_key)::numeric end;
      exception when others then
        raise exception 'publish_tariff_version: invalid rate for %/%', v_kind, v_key
          using errcode = '22023';
      end;
      if v_rate is null or v_rate < 0 then
        raise exception 'publish_tariff_version: rate must be >= 0' using errcode = '22023';
      end if;
      if v_cat.module_key in ('support_fee', 'capital_repair') and v_rate <= 0 then
        raise exception 'publish_tariff_version: rate must be > 0' using errcode = '22023';
      end if;
    end loop;
  end loop;

  v_fingerprint := md5(
    v_cat.id::text || '|' ||
    v_valid_from::text || '|' ||
    v_basis_type || '|' ||
    coalesce(p_basis_reference, '') || '|' ||
    coalesce(p_basis_date::text, '') || '|' ||
    v_note || '|' ||
    coalesce(p_decision_id::text, '') || '|' ||
    v_natural::text || '|' ||
    v_legal::text || '|' ||
    coalesce(v_quantity_basis, '')
  );

  select tv.* into v_existing
  from public.tariff_versions as tv
  where tv.idempotency_key = p_idempotency_key;

  if found then
    if v_existing.payload_fingerprint is distinct from v_fingerprint then
      raise exception 'publish_tariff_version: idempotency key conflict' using errcode = '23505';
    end if;
    return query
    select
      v_existing.id,
      v_existing.tariff_id,
      v_existing.valid_from,
      v_existing.status,
      public.tariff_rates_json(v_existing.id),
      v_existing.published_at;
    return;
  end if;

  if exists (
    select 1 from public.tariff_versions as tv
    where tv.tariff_id = v_cat.id
      and tv.valid_from = v_valid_from
      and tv.status = 'published'
      and tv.cancelled_at is null
  ) then
    raise exception 'publish_tariff_version: published version already exists for date'
      using errcode = '23505';
  end if;

  if p_decision_id is not null
     and not exists (
       select 1 from public.general_meeting_decisions as d where d.id = p_decision_id
     ) then
    raise exception 'publish_tariff_version: decision not found' using errcode = 'P0002';
  end if;

  insert into public.tariff_versions (
    tariff_id, valid_from, status, basis_type, basis_reference, basis_date, basis_note,
    decision_id, published_at, published_by, idempotency_key, payload_fingerprint,
    quantity_basis
  ) values (
    v_cat.id, v_valid_from, 'published', v_basis_type,
    nullif(btrim(coalesce(p_basis_reference, '')), ''),
    p_basis_date, v_note, p_decision_id, now(), auth.uid(),
    p_idempotency_key, v_fingerprint,
    v_quantity_basis
  )
  returning id into v_version_id;

  insert into public.tariff_rate_items (version_id, component_key, rate, subject_kind)
  select v_version_id, k, (v_natural ->> k)::numeric, 'natural'
  from unnest(v_cat.component_keys) as k;

  insert into public.tariff_rate_items (version_id, component_key, rate, subject_kind)
  select v_version_id, k, (v_legal ->> k)::numeric, 'legal'
  from unnest(v_cat.component_keys) as k;

  return query
  select
    v_version_id,
    v_cat.id,
    v_valid_from,
    'published'::text,
    public.tariff_rates_json(v_version_id),
    now();
exception
  when unique_violation then
    raise exception 'publish_tariff_version: conflict' using errcode = '23505';
end;
$function$;

revoke all on function public.publish_tariff_version(
  uuid, jsonb, text, text, uuid, integer, date, text, date, uuid, text
) from public, anon;
grant execute on function public.publish_tariff_version(
  uuid, jsonb, text, text, uuid, integer, date, text, date, uuid, text
) to authenticated;

-- ---------------------------------------------------------------------------
-- first_run_tariff_prep_ok + activation publish
-- ---------------------------------------------------------------------------

create or replace function public.first_run_tariff_prep_ok(p_key text, p_item jsonb)
 returns boolean
 language plpgsql
 stable
 set search_path to ''
as $function$
declare
  v_key text := lower(btrim(coalesce(p_key, '')));
  v_rate numeric;
  v_legal numeric;
  v_day numeric;
  v_night numeric;
  v_basis text;
  v_note text;
  v_ref text;
  v_decision text;
  v_date date;
  v_qb text;
begin
  if p_item is null or jsonb_typeof(p_item) <> 'object' then
    return false;
  end if;
  begin
    v_basis := lower(btrim(coalesce(p_item ->> 'basis_type', '')));
    v_note := btrim(coalesce(p_item ->> 'basis_note', ''));
    v_ref := nullif(btrim(coalesce(p_item ->> 'basis_reference', '')), '');
    v_decision := nullif(btrim(coalesce(p_item ->> 'decision_id', '')), '');
    if nullif(btrim(coalesce(p_item ->> 'basis_date', '')), '') is null then
      v_date := null;
    else
      v_date := (p_item ->> 'basis_date')::date;
    end if;
    if v_key = 'support_fee' then
      v_rate := (p_item ->> 'rate_natural')::numeric;
      v_legal := coalesce((p_item ->> 'rate_legal')::numeric, v_rate);
      v_qb := public.support_fee_normalize_quantity_basis(p_item ->> 'quantity_basis');
      return v_rate > 0
        and v_legal > 0
        and v_basis in ('external_decision', 'general_meeting')
        and v_qb in ('gross_area', 'ideal_parts_area');
    elsif v_key = 'capital_repair' then
      v_rate := (p_item ->> 'rate_natural')::numeric;
      v_legal := coalesce((p_item ->> 'rate_legal')::numeric, v_rate);
      return v_rate > 0
        and v_legal > 0
        and v_basis in ('external_decision', 'general_meeting');
    elsif v_key = 'water' then
      v_rate := (p_item ->> 'rate')::numeric;
      return v_rate is not null
        and v_rate >= 0
        and v_basis in ('supplier_notice', 'invoice', 'other');
    elsif v_key = 'electricity' then
      v_day := (p_item ->> 'day')::numeric;
      v_night := (p_item ->> 'night')::numeric;
      return v_day is not null
        and v_night is not null
        and v_day >= 0
        and v_night >= 0
        and v_basis in ('supplier_notice', 'invoice', 'other');
    elsif v_key = 'internet' then
      v_rate := (p_item ->> 'package_30')::numeric;
      v_day := (p_item ->> 'day')::numeric;
      return v_rate >= 0
        and v_day >= 0
        and v_basis in ('supplier_notice', 'invoice', 'other')
        and v_ref is not null
        and v_note <> '';
    end if;
  exception
    when others then
      return false;
  end;
  return false;
end;
$function$;

revoke all on function public.first_run_tariff_prep_ok(text, jsonb) from public, anon;
grant execute on function public.first_run_tariff_prep_ok(text, jsonb) to authenticated;


-- first_run_publish_activation_tariffs is applied in 20261130355300

-- list_tariff_history + list_tariffs: expose quantity_basis
-- ---------------------------------------------------------------------------

drop function if exists public.list_tariff_history(uuid, text, date, date, date, uuid, integer);

create or replace function public.list_tariff_history(
  p_tariff_id uuid,
  p_status text default null,
  p_valid_from_from date default null,
  p_valid_from_to date default null,
  p_cursor_valid_from date default null,
  p_cursor_id uuid default null,
  p_limit integer default 50
)
returns table (
  version_id uuid,
  tariff_id uuid,
  valid_from date,
  status text,
  rates jsonb,
  basis_type text,
  basis_reference text,
  basis_date date,
  basis_note text,
  decision_id uuid,
  published_at timestamptz,
  published_by uuid,
  legacy_author text,
  cancelled_at timestamptz,
  cancellation_reason text,
  quantity_basis text
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_limit integer;
begin
  if auth.uid() is null then
    raise exception 'list_tariff_history: not authenticated' using errcode = '28000';
  end if;
  if not public.tariff_can_view() then
    raise exception 'list_tariff_history: not allowed' using errcode = '42501';
  end if;
  if p_tariff_id is null then
    raise exception 'list_tariff_history: tariff required' using errcode = '22023';
  end if;

  v_limit := least(greatest(coalesce(p_limit, 50), 1), 100);

  return query
  select
    tv.id,
    tv.tariff_id,
    tv.valid_from,
    tv.status,
    public.tariff_rates_json(tv.id),
    tv.basis_type,
    tv.basis_reference,
    tv.basis_date,
    tv.basis_note,
    tv.decision_id,
    tv.published_at,
    tv.published_by,
    tv.legacy_author,
    tv.cancelled_at,
    tv.cancellation_reason,
    tv.quantity_basis
  from public.tariff_versions as tv
  where tv.tariff_id = p_tariff_id
    and (p_status is null or tv.status = btrim(p_status))
    and (p_valid_from_from is null or tv.valid_from >= p_valid_from_from)
    and (p_valid_from_to is null or tv.valid_from <= p_valid_from_to)
    and (
      p_cursor_valid_from is null
      or p_cursor_id is null
      or (tv.valid_from, tv.id) < (p_cursor_valid_from, p_cursor_id)
    )
  order by tv.valid_from desc, tv.id desc
  limit v_limit;
end;
$fn$;

revoke all on function public.list_tariff_history(uuid, text, date, date, date, uuid, integer) from public;
revoke execute on function public.list_tariff_history(uuid, text, date, date, date, uuid, integer) from anon;
grant execute on function public.list_tariff_history(uuid, text, date, date, date, uuid, integer) to authenticated;

drop function if exists public.list_tariffs(text, boolean, integer);

create or replace function public.list_tariffs(
  p_module_key text default null,
  p_active_only boolean default true,
  p_limit integer default 50
)
returns table (
  tariff_id uuid,
  tariff_key text,
  module_key text,
  default_name text,
  unit_code text,
  currency text,
  calculation_type text,
  billing_period text,
  application_basis text,
  governance_type text,
  component_keys text[],
  active boolean,
  current_version_id uuid,
  current_valid_from date,
  current_rates jsonb,
  current_basis_type text,
  current_basis_note text,
  current_basis_date date,
  current_published_at timestamptz,
  current_legacy_author text,
  nearest_future_version_id uuid,
  nearest_future_valid_from date,
  nearest_future_rates jsonb,
  nearest_future_basis_type text,
  nearest_future_basis_note text,
  nearest_future_basis_date date,
  nearest_future_published_at timestamptz,
  current_rates_legal jsonb,
  nearest_future_rates_legal jsonb,
  current_quantity_basis text,
  nearest_future_quantity_basis text
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_limit integer;
  v_today date := public.tariff_sofia_today();
  v_year_start date := make_date(extract(year from public.tariff_sofia_today())::int, 1, 1);
begin
  if auth.uid() is null then
    raise exception 'list_tariffs: not authenticated' using errcode = '28000';
  end if;
  if not public.tariff_can_view() then
    raise exception 'list_tariffs: not allowed' using errcode = '42501';
  end if;

  v_limit := least(greatest(coalesce(p_limit, 50), 1), 100);

  return query
  select
    c.id,
    c.tariff_key,
    c.module_key,
    c.default_name,
    c.unit_code,
    c.currency,
    c.calculation_type,
    c.billing_period,
    c.application_basis,
    c.governance_type,
    c.component_keys,
    c.active,
    cur.id,
    cur.valid_from,
    case when cur.id is null then null else public.tariff_rates_json(cur.id, 'natural') end,
    cur.basis_type,
    cur.basis_note,
    cur.basis_date,
    cur.published_at,
    cur.legacy_author,
    fut.id,
    fut.valid_from,
    case when fut.id is null then null else public.tariff_rates_json(fut.id, 'natural') end,
    fut.basis_type,
    fut.basis_note,
    fut.basis_date,
    fut.published_at,
    case when cur.id is null then null else public.tariff_rates_json(cur.id, 'legal') end,
    case when fut.id is null then null else public.tariff_rates_json(fut.id, 'legal') end,
    cur.quantity_basis,
    fut.quantity_basis
  from public.tariff_catalog as c
  left join lateral (
    select tv.*
    from public.tariff_versions as tv
    where tv.tariff_id = c.id
      and tv.status = 'published'
      and tv.id = case
        when c.application_basis = 'billing_year' then public.tariff_version_for_billing_year(
          c.id,
          extract(year from v_today)::integer
        )
        else (
          select tv2.id
          from public.tariff_versions as tv2
          where tv2.tariff_id = c.id
            and tv2.status = 'published'
            and tv2.cancelled_at is null
            and tv2.valid_from <= v_today
          order by tv2.valid_from desc, tv2.id desc
          limit 1
        )
      end
  ) as cur on true
  left join lateral (
    select tv.*
    from public.tariff_versions as tv
    where tv.tariff_id = c.id
      and tv.status = 'published'
      and tv.valid_from > coalesce(
        cur.valid_from,
        case
          when c.application_basis = 'billing_year' then v_year_start
          else v_today
        end
      )
    order by tv.valid_from asc, tv.id asc
    limit 1
  ) as fut on true
  where (p_module_key is null or c.module_key = btrim(p_module_key))
    and (not coalesce(p_active_only, true) or c.active is true)
  order by c.module_key, c.tariff_key
  limit v_limit;
end;
$fn$;

revoke all on function public.list_tariffs(text, boolean, integer) from public;
revoke execute on function public.list_tariffs(text, boolean, integer) from anon;
grant execute on function public.list_tariffs(text, boolean, integer) to authenticated;

commit;
