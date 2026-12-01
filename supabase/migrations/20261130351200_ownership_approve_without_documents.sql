-- Ownership change approve: documents are optional.
-- Admin accepts or rejects (reject requires a reason). No deed/upload gate.

begin;

-- Drop both overloads so we can recreate without DEFAULTs on the wide form.
-- Defaults on optional args made PostgREST/UI calls with only p_transfer_id ambiguous.
drop function if exists public.admin_approve_owner_transfer(bigint);
drop function if exists public.admin_approve_owner_transfer(
  bigint, jsonb, text, text, date, text, date, jsonb
);

create or replace function public.admin_approve_owner_transfer(
  p_transfer_id bigint,
  p_target_owners jsonb,
  p_document_type text,
  p_document_number text,
  p_document_date date,
  p_supporting_document_path text,
  p_legal_effective_date date,
  p_record_inherited_liabilities jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_tr public.owner_transfers%rowtype;
  v_prop public.properties%rowtype;
  v_targets jsonb;
  v_current_hash text;
  v_book jsonb;
  v_debt jsonb;
  v_gate boolean := false;
  v_doc_type text;
  v_doc_num text;
  v_doc_date date;
  v_sup_path text;
  v_legal_date date;
  v_liab jsonb;
  v_email text := lower(nullif(btrim(coalesce(auth.email(), '')), ''));
  v_share_n integer;
  v_own_type text;
  v_subject_before text;
  v_subject_after text;
  v_skip_debt boolean := false;
begin
  perform public.admin_assert_book_admin();
  perform public.property_book_set_mutating(true);

  select t.* into v_tr
  from public.owner_transfers as t
  where t.id = p_transfer_id
  for update;

  if not found then
    raise exception 'admin_approve_owner_transfer: not found' using errcode = 'P0002';
  end if;
  if v_tr.status is distinct from 'ожидает' then
    raise exception 'admin_approve_owner_transfer: not pending' using errcode = 'P0001';
  end if;

  select p.* into v_prop
  from public.properties as p
  where p.id = v_tr.property_id;
  if not found then
    raise exception 'admin_approve_owner_transfer: property not found' using errcode = 'P0002';
  end if;

  v_current_hash := public.ownership_change_roster_hash(v_tr.property_id);
  if v_tr.baseline_roster_hash is not null
     and v_tr.baseline_roster_hash is distinct from v_current_hash
  then
    raise exception 'admin_approve_owner_transfer: stale Book baseline — reject and resubmit'
      using errcode = 'P0001';
  end if;

  v_targets := coalesce(p_target_owners, v_tr.target_owners);
  if v_targets is null or jsonb_typeof(v_targets) <> 'array' then
    v_targets := jsonb_build_array(jsonb_build_object(
      'entity_kind', 'natural_person',
      'first_name', split_part(btrim(v_tr.to_owner_name), ' ', 1),
      'last_name', nullif(btrim(substr(btrim(v_tr.to_owner_name), length(split_part(btrim(v_tr.to_owner_name), ' ', 1)) + 2)), ''),
      'email', lower(btrim(v_tr.to_owner_email)),
      'ownership_share_percent', 100,
      'ideal_parts_percent', coalesce(v_prop.ideal_parts_percent, 0)
    ));
    if (v_targets -> 0 ->> 'last_name') is null then
      v_targets := jsonb_set(v_targets, '{0,last_name}', to_jsonb(v_targets -> 0 ->> 'first_name'));
    end if;
  end if;

  perform public.ownership_change_validate_owners(v_tr.property_id, v_targets);

  -- Documents optional: keep any values already on the transfer or passed by admin.
  v_doc_type := coalesce(nullif(btrim(coalesce(p_document_type, '')), ''), v_tr.document_type);
  v_doc_num := coalesce(nullif(btrim(coalesce(p_document_number, '')), ''), v_tr.document_number);
  v_doc_date := coalesce(p_document_date, v_tr.document_date);
  v_sup_path := coalesce(
    nullif(btrim(coalesce(p_supporting_document_path, '')), ''),
    v_tr.supporting_document_path
  );
  v_legal_date := coalesce(p_legal_effective_date, v_tr.legal_effective_date, public.tariff_sofia_today());

  select s.ordinary_debt_gate_enabled into v_gate
  from public.ownership_change_settings as s
  where s.id = 1;

  v_debt := public.ownership_change_overdue_debt(v_tr.property_id);

  v_skip_debt := v_tr.change_kind in ('inheritance', 'correction_link')
    or coalesce(v_tr.change_reason, '') in ('inheritance', 'correction');

  if not v_skip_debt
     and v_tr.change_kind in ('ordinary', 'admin_initiated', 'entity_person')
     and coalesce(v_gate, false)
     and (v_debt ->> 'blocks_ordinary')::boolean
  then
    raise exception 'admin_approve_owner_transfer: overdue unpaid obligations block ordinary approval (eur=%)',
      v_debt ->> 'overdue_unpaid_eur'
      using errcode = 'P0001';
  end if;

  v_subject_before := public.property_tariff_subject_kind(v_tr.property_id);

  v_share_n := jsonb_array_length(v_targets);
  v_own_type := case when v_share_n > 1 then 'shared' else 'sole' end;

  update public.properties as p
     set ownership_type = v_own_type
   where p.id = v_tr.property_id;

  v_book := public.admin_replace_property_book_owners(v_tr.property_id, v_targets);

  update public.properties as p
     set owner_phone = coalesce(v_tr.to_owner_phone, p.owner_phone)
   where p.id = v_tr.property_id;

  if p_record_inherited_liabilities is not null
     and jsonb_typeof(p_record_inherited_liabilities) = 'array'
  then
    for v_liab in select value from jsonb_array_elements(p_record_inherited_liabilities) as t(value)
    loop
      insert into public.ownership_inherited_liabilities (
        property_id, transfer_id, heir_email, heir_name, amount_eur,
        basis_document_type, basis_document_number, basis_document_date,
        note, created_by_email,
        obligation_ref, accepted_status, inventory_limited, decision_document_ref
      ) values (
        v_tr.property_id,
        p_transfer_id,
        lower(nullif(btrim(coalesce(v_liab ->> 'heir_email', '')), '')),
        nullif(btrim(coalesce(v_liab ->> 'heir_name', '')), ''),
        (v_liab ->> 'amount_eur')::numeric,
        nullif(btrim(coalesce(v_liab ->> 'basis_document_type', '')), ''),
        nullif(btrim(coalesce(v_liab ->> 'basis_document_number', '')), ''),
        nullif(v_liab ->> 'basis_document_date', '')::date,
        nullif(btrim(coalesce(v_liab ->> 'note', '')), ''),
        v_email,
        nullif(btrim(coalesce(v_liab ->> 'obligation_ref', '')), ''),
        coalesce(nullif(btrim(coalesce(v_liab ->> 'accepted_status', '')), ''), 'recorded'),
        coalesce((v_liab ->> 'inventory_limited')::boolean, false),
        nullif(btrim(coalesce(v_liab ->> 'decision_document_ref', '')), '')
      );
    end loop;
  end if;

  insert into public.property_book_transfer_approve_gate (transfer_id)
  values (p_transfer_id)
  on conflict (transfer_id) do update set created_at = now();

  update public.owner_transfers as t
     set status = 'утверждена',
         decided_at = now(),
         decided_by = v_email,
         document_type = v_doc_type,
         document_number = v_doc_num,
         document_date = v_doc_date,
         supporting_document_path = v_sup_path,
         legal_effective_date = v_legal_date,
         target_owners = v_targets,
         debt_check_result = v_debt,
         debt_gate_applied = coalesce(v_gate, false) and not v_skip_debt
   where t.id = p_transfer_id;

  delete from public.property_book_transfer_approve_gate as g
   where g.transfer_id = p_transfer_id;

  v_subject_after := public.property_tariff_subject_kind(v_tr.property_id);

  perform public.log_property_change(
    v_tr.property_id,
    'book_ui',
    'book',
    'replace_owners',
    jsonb_build_object(
      'transfer_id', p_transfer_id,
      'change_kind', v_tr.change_kind,
      'change_reason', v_tr.change_reason,
      'legal_effective_date', v_legal_date,
      'system_approval_at', now(),
      'debt_check', v_debt,
      'tariff_subject_before', v_subject_before,
      'tariff_subject_after', v_subject_after,
      'tariff_prospective_only', true,
      'baseline', v_tr.baseline_owners,
      'target', v_targets
    ),
    'ownership_change_approved'
  );

  perform public.ownership_change_notify(
    p_transfer_id, v_tr.property_id, 'approved',
    public.ownership_change_affected_emails(
      v_tr.property_id, v_tr.baseline_owners, v_targets
    ),
    jsonb_build_object(
      'legal_effective_date', v_legal_date,
      'decided_at', now(),
      'debt_check', v_debt
    )
  );

  perform public.property_book_set_mutating(false);

  return jsonb_build_object(
    'ok', true,
    'transfer_id', p_transfer_id,
    'property_id', v_tr.property_id,
    'legal_effective_date', v_legal_date,
    'debt_check', v_debt,
    'debt_gate_applied', coalesce(v_gate, false) and not v_skip_debt,
    'tariff_subject_before', v_subject_before,
    'tariff_subject_after', v_subject_after,
    'book', v_book
  );
exception
  when others then
    delete from public.property_book_transfer_approve_gate as g
     where g.transfer_id = p_transfer_id;
    perform public.property_book_set_mutating(false);
    raise;
end;
$fn$;

revoke all on function public.admin_approve_owner_transfer(
  bigint, jsonb, text, text, date, text, date, jsonb
) from public, anon;
grant execute on function public.admin_approve_owner_transfer(
  bigint, jsonb, text, text, date, text, date, jsonb
) to authenticated;

create or replace function public.admin_approve_owner_transfer(p_transfer_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  return public.admin_approve_owner_transfer(
    p_transfer_id, null, null, null, null, null, null, null
  );
end;
$fn$;

revoke all on function public.admin_approve_owner_transfer(bigint) from public, anon;
grant execute on function public.admin_approve_owner_transfer(bigint) to authenticated;

comment on function public.admin_approve_owner_transfer(bigint) is
  'Approve pending ownership change without requiring supporting documents. Reject path still requires a reason.';

commit;
