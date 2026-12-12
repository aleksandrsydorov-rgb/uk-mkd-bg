-- Mandatory first-run stage: publish portal legal pack before wizard finish.


begin;

insert into public.first_run_stage_catalog (
  stage_key, sort_order, required, module_key, label_i18n_key
)
values (
  'legal_documents', 980, true, null, 'admin.firstRunStageLegal'
)
on conflict (stage_key) do update
set
  sort_order = excluded.sort_order,
  required = excluded.required,
  module_key = excluded.module_key,
  label_i18n_key = excluded.label_i18n_key;

create or replace function public.first_run_assert_legal_documents_ready(p_installation_id uuid)
returns void
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_kind text;
  v_rev uuid;
begin
  if p_installation_id is null then
    raise exception 'first_run: installation missing' using errcode = 'P0001';
  end if;

  foreach v_kind in array array[
    'operator_contacts', 'portal_terms', 'privacy', 'cookies', 'house_rules'
  ]
  loop
    v_rev := public.portal_legal_visitor_revision(v_kind);
    if v_rev is null then
      raise exception 'first_run: legal document % not published', v_kind
        using errcode = 'P0001';
    end if;
  end loop;

  if not exists (
    select 1
    from public.portal_legal_revisions as r
    where r.id = public.portal_legal_visitor_revision('portal_terms')
      and r.acceptance_required is true
  ) then
    raise exception 'first_run: portal_terms must require acceptance'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1
    from public.portal_legal_revisions as r
    where r.id = public.portal_legal_visitor_revision('privacy')
      and r.offer_acknowledgement is true
  ) then
    raise exception 'first_run: privacy must offer acknowledgement'
      using errcode = 'P0001';
  end if;

  if not exists (
    select 1
    from public.portal_legal_revisions as r
    where r.id = public.portal_legal_visitor_revision('house_rules')
      and r.offer_acknowledgement is true
      and nullif(btrim(coalesce(r.approval_act_ref, '')), '') is not null
      and r.approval_act_date is not null
  ) then
    raise exception 'first_run: house_rules approval act required'
      using errcode = 'P0001';
  end if;
end;
$function$;

revoke all on function public.first_run_assert_legal_documents_ready(uuid) from public, anon;
grant execute on function public.first_run_assert_legal_documents_ready(uuid) to authenticated;

create or replace function public.first_run_coerce_next_stage(
  p_installation_id uuid,
  p_completed_stage text,
  p_requested_next text
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_draft jsonb;
  v_next text := nullif(btrim(coalesce(p_requested_next, '')), '');
  v_internet boolean;
  v_internet_done boolean;
  v_need_budget boolean;
  v_need_inventory boolean;
  v_inventory_done boolean;
begin
  select i.first_run_draft into v_draft
  from public.platform_installations as i
  where i.id = p_installation_id;
  v_draft := coalesce(v_draft, '{}'::jsonb);
  v_internet := public.first_run_draft_has_module(v_draft, 'internet');
  select exists (
    select 1
    from public.first_run_stage_progress as p
    where p.installation_id = p_installation_id
      and p.stage_key = 'internet_opening'
      and p.status in ('complete', 'skipped')
  ) into v_internet_done;
  v_need_budget := public.first_run_draft_has_module(v_draft, 'budget');
  v_need_inventory := public.first_run_draft_has_module(v_draft, 'inventory');
  select exists (
    select 1
    from public.first_run_stage_progress as p
    where p.installation_id = p_installation_id
      and p.stage_key = 'inventory_opening'
      and p.status in ('complete', 'skipped')
  ) into v_inventory_done;

  if p_completed_stage = 'capital_repair_opening' then
    if v_next is null then
      return case when v_internet then 'internet_opening' else 'tariffs' end;
    end if;
    if v_internet and not v_internet_done
       and v_next in (
         'tariffs', 'budget', 'uk_expenses_opening', 'inventory_opening',
         'legal_documents', 'complete'
       ) then
      return 'internet_opening';
    end if;
    return v_next;
  end if;

  if p_completed_stage = 'internet_opening' then
    if v_next is null or v_next in (
      'budget', 'uk_expenses_opening', 'inventory_opening', 'legal_documents', 'complete'
    ) then
      return 'tariffs';
    end if;
    return v_next;
  end if;

  if p_completed_stage = 'tariffs' then
    if v_internet and not v_internet_done then
      return 'internet_opening';
    end if;
    if not v_internet then
      perform public.first_run_skip_stage(p_installation_id, 'internet_opening');
    end if;
    if v_next is null or v_next = 'internet_opening' then
      return case when v_need_budget then 'budget' else 'uk_expenses_opening' end;
    end if;
    return v_next;
  end if;

  if p_completed_stage = 'uk_expenses_opening' then
    if not v_need_inventory then
      perform public.first_run_skip_stage(p_installation_id, 'inventory_opening');
      if v_next is null or v_next in ('inventory_opening', 'complete') then
        return 'legal_documents';
      end if;
      return v_next;
    end if;
    if v_next is null or v_next in ('complete', 'legal_documents') then
      return 'inventory_opening';
    end if;
    return v_next;
  end if;

  if p_completed_stage = 'inventory_opening' then
    if v_next is null or v_next = 'complete' then
      return 'legal_documents';
    end if;
    return v_next;
  end if;

  if p_completed_stage = 'legal_documents' then
    if v_next is null then
      return 'complete';
    end if;
    return v_next;
  end if;

  return v_next;
end;
$function$;

revoke all on function public.first_run_coerce_next_stage(uuid, text, text) from public, anon;
grant execute on function public.first_run_coerce_next_stage(uuid, text, text) to authenticated;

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
    'support_fee_opening', 'capital_repair_opening', 'tariffs', 'budget',
    'uk_expenses_opening', 'legal_documents'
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

  perform public.first_run_assert_legal_documents_ready(p_installation_id);
end;
$function$;

revoke all on function public.first_run_assert_ready_to_complete(uuid) from public, anon;
grant execute on function public.first_run_assert_ready_to_complete(uuid) to authenticated;

commit;
