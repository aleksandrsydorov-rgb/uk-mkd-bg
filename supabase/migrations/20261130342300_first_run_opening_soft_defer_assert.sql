-- Soft-defer inventarisation (402/403/410+) writes blank-amount rows into
-- *_opening_pending (status needs_initial). Stage-complete asserts still required
-- rows only in *_opening_imports, so UI commit of a blank template succeeded but
-- admin_complete_first_run_stage failed with "opening batch is empty".
--
-- Accept either a committed import row OR an open soft-defer pending slot per
-- apartment / billing year. Fund cash opening remains mandatory for capital repair.

create or replace function public.first_run_assert_support_fee_opening_ready(p_installation_id uuid)
returns void
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_props int;
  v_missing text;
  v_years int;
begin
  select count(*)::int into v_props from public.properties;
  if v_props <= 0 then
    raise exception 'first_run: support_fee opening requires property book apartments'
      using errcode = 'P0001';
  end if;

  if not exists (select 1 from public.support_fee_opening_imports)
     and not exists (
       select 1 from public.support_fee_opening_pending u
       where u.status in ('needs_initial', 'confirmed')
     ) then
    raise exception 'first_run: support_fee opening batch is empty'
      using errcode = 'P0001';
  end if;

  select count(distinct billing_year)::int into v_years
  from (
    select billing_year from public.support_fee_opening_imports
    union
    select billing_year from public.support_fee_opening_pending
    where status in ('needs_initial', 'confirmed')
  ) y;
  if v_years is null or v_years < 1 then
    raise exception 'first_run: support_fee opening period missing'
      using errcode = 'P0001';
  end if;

  -- Every apartment must have import OR open soft-defer pending for every inventarised year.
  select string_agg(fmt, ', ' order by fmt)
  into v_missing
  from (
    select p.apartment_number || '@' || y.billing_year::text as fmt
    from public.properties as p
    cross join (
      select distinct billing_year from public.support_fee_opening_imports
      union
      select distinct billing_year from public.support_fee_opening_pending
      where status in ('needs_initial', 'confirmed')
    ) as y
    where not exists (
      select 1
      from public.support_fee_opening_imports as i
      where i.property_id = p.id
        and i.billing_year = y.billing_year
        and i.obligation_type = 'support_fee'
    )
    and not exists (
      select 1
      from public.support_fee_opening_pending as u
      where u.property_id = p.id
        and u.billing_year = y.billing_year
        and u.status in ('needs_initial', 'confirmed')
    )
  ) as miss;

  if v_missing is not null then
    raise exception 'first_run: support_fee opening missing apartments/years: %', v_missing
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.module_lifecycle ml
    where ml.installation_id = p_installation_id
      and ml.module_key = 'support_fee'
      and ml.state = 'ACTIVE'
  ) then
    raise exception 'first_run: support_fee must be ACTIVE before stage complete'
      using errcode = 'P0001';
  end if;
end;
$function$;

revoke all on function public.first_run_assert_support_fee_opening_ready(uuid) from public, anon;
grant execute on function public.first_run_assert_support_fee_opening_ready(uuid) to authenticated;

create or replace function public.first_run_assert_capital_repair_opening_ready(p_installation_id uuid)
returns void
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_props int;
  v_missing text;
  v_years int;
begin
  select count(*)::int into v_props from public.properties;
  if v_props <= 0 then
    raise exception 'first_run: capital_repair opening requires property book apartments'
      using errcode = 'P0001';
  end if;

  if not exists (select 1 from public.capital_repair_opening_imports)
     and not exists (
       select 1 from public.capital_repair_opening_pending u
       where u.status in ('needs_initial', 'confirmed')
     ) then
    raise exception 'first_run: capital_repair opening batch is empty'
      using errcode = 'P0001';
  end if;

  select count(distinct billing_year)::int into v_years
  from (
    select billing_year from public.capital_repair_opening_imports
    union
    select billing_year from public.capital_repair_opening_pending
    where status in ('needs_initial', 'confirmed')
  ) y;
  if v_years is null or v_years < 1 then
    raise exception 'first_run: capital_repair opening period missing'
      using errcode = 'P0001';
  end if;

  select string_agg(fmt, ', ' order by fmt)
  into v_missing
  from (
    select p.apartment_number || '@' || y.billing_year::text as fmt
    from public.properties as p
    cross join (
      select distinct billing_year from public.capital_repair_opening_imports
      union
      select distinct billing_year from public.capital_repair_opening_pending
      where status in ('needs_initial', 'confirmed')
    ) as y
    where not exists (
      select 1
      from public.capital_repair_opening_imports as i
      where i.property_id = p.id
        and i.billing_year = y.billing_year
    )
    and not exists (
      select 1
      from public.capital_repair_opening_pending as u
      where u.property_id = p.id
        and u.billing_year = y.billing_year
        and u.status in ('needs_initial', 'confirmed')
    )
  ) as miss;

  if v_missing is not null then
    raise exception 'first_run: capital_repair opening missing apartments/years: %', v_missing
      using errcode = 'P0001';
  end if;

  if not exists (select 1 from public.capital_repair_fund_cash_opening) then
    raise exception 'first_run: capital_repair fund cash opening required'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.module_lifecycle ml
    where ml.installation_id = p_installation_id
      and ml.module_key = 'capital_repair'
      and ml.state = 'ACTIVE'
  ) then
    raise exception 'first_run: capital_repair must be ACTIVE before stage complete'
      using errcode = 'P0001';
  end if;
end;
$function$;

revoke all on function public.first_run_assert_capital_repair_opening_ready(uuid) from public, anon;
grant execute on function public.first_run_assert_capital_repair_opening_ready(uuid) to authenticated;

-- Also used when completing uk_expenses / finish: must accept soft-defer pending.
create or replace function public.first_run_assert_ready_to_complete(p_installation_id uuid)
returns void
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_inst public.platform_installations%rowtype;
  v_need_water boolean := false;
  v_need_elec boolean := false;
  v_need_budget boolean := false;
  v_book_state text;
  v_water_state text;
  v_elec_state text;
  v_sf_state text;
  v_cr_state text;
  v_stage_status text;
begin
  select * into v_inst
  from public.platform_installations as i
  where i.id = p_installation_id;
  if not found then
    raise exception 'first_run: installation missing' using errcode = 'P0001';
  end if;

  perform public.first_run_assert_building_profile_ready(p_installation_id);

  foreach v_stage_status in array array[
    'welcome', 'modules_select', 'complex_card',
    'support_fee_opening', 'capital_repair_opening', 'tariffs', 'budget', 'uk_expenses_opening'
  ]
  loop
    if not exists (
      select 1 from public.first_run_stage_progress p
      where p.installation_id = p_installation_id
        and p.stage_key = v_stage_status
        and p.status = 'complete'
    ) then
      raise exception 'first_run: stage % not complete', v_stage_status using errcode = 'P0001';
    end if;
  end loop;

  -- Property book: legacy single stage OR apartments + owners substages.
  if not exists (
    select 1 from public.first_run_stage_progress p
    where p.installation_id = p_installation_id
      and p.stage_key = 'property_book'
      and p.status = 'complete'
  ) and not (
    exists (
      select 1 from public.first_run_stage_progress p
      where p.installation_id = p_installation_id
        and p.stage_key = 'property_book_objects'
        and p.status = 'complete'
    )
    and exists (
      select 1 from public.first_run_stage_progress p
      where p.installation_id = p_installation_id
        and p.stage_key = 'property_book_owners'
        and p.status = 'complete'
    )
  ) then
    raise exception 'first_run: stage property_book not complete' using errcode = 'P0001';
  end if;

  v_need_water := public.first_run_draft_has_module(v_inst.first_run_draft, 'water');
  v_need_elec := public.first_run_draft_has_module(v_inst.first_run_draft, 'electricity');
  v_need_budget := public.first_run_draft_has_module(v_inst.first_run_draft, 'budget');

  select ml.state into v_book_state
  from public.module_lifecycle as ml
  where ml.installation_id = p_installation_id and ml.module_key = 'property_book';
  if v_book_state is distinct from 'ACTIVE' then
    raise exception 'first_run: property_book must be ACTIVE (got %)', coalesce(v_book_state, 'missing')
      using errcode = 'P0001';
  end if;

  if v_need_water then
    if not exists (
      select 1 from public.first_run_stage_progress p
      where p.installation_id = p_installation_id
        and p.stage_key = 'meters_water' and p.status = 'complete'
    ) then
      raise exception 'first_run: meters_water stage not complete' using errcode = 'P0001';
    end if;
    select ml.state into v_water_state
    from public.module_lifecycle as ml
    where ml.installation_id = p_installation_id and ml.module_key = 'water';
    if v_water_state is distinct from 'ACTIVE' then
      raise exception 'first_run: water must be ACTIVE (got %)', coalesce(v_water_state, 'missing')
        using errcode = 'P0001';
    end if;
  end if;

  if v_need_elec then
    if not exists (
      select 1 from public.first_run_stage_progress p
      where p.installation_id = p_installation_id
        and p.stage_key = 'meters_electricity' and p.status = 'complete'
    ) then
      raise exception 'first_run: meters_electricity stage not complete' using errcode = 'P0001';
    end if;
    select ml.state into v_elec_state
    from public.module_lifecycle as ml
    where ml.installation_id = p_installation_id and ml.module_key = 'electricity';
    if v_elec_state is distinct from 'ACTIVE' then
      raise exception 'first_run: electricity must be ACTIVE (got %)', coalesce(v_elec_state, 'missing')
        using errcode = 'P0001';
    end if;
  end if;

  select ml.state into v_sf_state
  from public.module_lifecycle as ml
  where ml.installation_id = p_installation_id and ml.module_key = 'support_fee';
  if v_sf_state is distinct from 'ACTIVE' then
    raise exception 'first_run: support_fee must be ACTIVE (got %)', coalesce(v_sf_state, 'missing')
      using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.support_fee_opening_imports)
     and not exists (
       select 1 from public.support_fee_opening_pending u
       where u.status in ('needs_initial', 'confirmed')
     ) then
    raise exception 'first_run: support_fee opening inventarisation missing' using errcode = 'P0001';
  end if;

  perform public.first_run_assert_capital_repair_opening_ready(p_installation_id);

  select ml.state into v_cr_state
  from public.module_lifecycle as ml
  where ml.installation_id = p_installation_id and ml.module_key = 'capital_repair';
  if v_cr_state is distinct from 'ACTIVE' then
    raise exception 'first_run: capital_repair must be ACTIVE (got %)', coalesce(v_cr_state, 'missing')
      using errcode = 'P0001';
  end if;

  perform public.first_run_assert_tariffs_ready(p_installation_id);

  if public.first_run_draft_has_module(v_inst.first_run_draft, 'internet') then
    if not exists (
      select 1 from public.first_run_stage_progress p
      where p.installation_id = p_installation_id
        and p.stage_key = 'internet_opening'
        and p.status = 'complete'
    ) then
      raise exception 'first_run: stage internet_opening not complete' using errcode = 'P0001';
    end if;
    perform public.first_run_assert_internet_opening_ready(p_installation_id);
  end if;

  if v_need_budget then
    perform public.first_run_assert_budget_ready(p_installation_id);
  end if;
  perform public.first_run_assert_uk_expenses_opening_ready(p_installation_id);

  if public.first_run_draft_has_module(v_inst.first_run_draft, 'inventory') then
    if not exists (
      select 1 from public.first_run_stage_progress p
      where p.installation_id = p_installation_id
        and p.stage_key = 'inventory_opening'
        and p.status in ('complete', 'skipped')
    ) then
      raise exception 'first_run: stage inventory_opening not complete' using errcode = 'P0001';
    end if;
    perform public.first_run_assert_inventory_opening_ready(p_installation_id);
  end if;
end;
$function$;

revoke all on function public.first_run_assert_ready_to_complete(uuid) from public, anon;
grant execute on function public.first_run_assert_ready_to_complete(uuid) to authenticated;

