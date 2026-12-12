-- House rules publish like cookies: no approval act gate, no owner offer-ack requirement.


begin;

create or replace function public.portal_legal_admin_publish(
  p_revision_id uuid,
  p_acceptance_required boolean,
  p_offer_acknowledgement boolean,
  p_approval_ref text,
  p_approval_date date
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  rev public.portal_legal_revisions%rowtype;
  ident record;
  accept_flag boolean;
  offer_flag boolean;
begin
  perform public.portal_legal_assert_publish();
  select * into ident from public.portal_legal_admin_identity();
  select * into rev from public.portal_legal_revisions where id = p_revision_id for update;
  if rev.id is null or rev.status <> 'draft' then
    raise exception 'portal_legal_not_draft' using errcode = '42501';
  end if;

  accept_flag := case when rev.document_kind = 'portal_terms' then coalesce(p_acceptance_required, false) else false end;
  -- Cookies / house_rules / operator: no offer acknowledgement. Privacy only.
  offer_flag := case
    when rev.document_kind = 'privacy' then coalesce(p_offer_acknowledgement, false)
    else false
  end;

  -- Optional legacy approval fields for house_rules (no longer required to publish).
  if rev.document_kind = 'house_rules'
     and (nullif(btrim(coalesce(p_approval_ref, '')), '') is not null or p_approval_date is not null) then
    perform public.portal_legal_admin_save_approval(p_revision_id, p_approval_ref, p_approval_date);
  end if;

  perform public.portal_legal_set_draft_policy(rev.id, accept_flag, offer_flag);
  perform public.portal_legal_publish(rev.id);

  select * into rev from public.portal_legal_revisions where id = p_revision_id;
  insert into public.portal_legal_audit (
    complex_id, actor_user_id, actor_email, actor_role, action, revision_id, detail
  ) values (
    public.portal_legal_complex_id(),
    ident.user_id,
    ident.email,
    ident.actor_role,
    'publish',
    rev.id,
    jsonb_build_object(
      'document_kind', rev.document_kind,
      'revision_number', rev.revision_number,
      'effective_on', rev.effective_on,
      'published_at', rev.published_at,
      'acceptance_required', rev.acceptance_required,
      'offer_acknowledgement', rev.offer_acknowledgement,
      'approval_act_ref', rev.approval_act_ref,
      'approval_act_date', rev.approval_act_date,
      'scheduled', rev.effective_on is not null and rev.effective_on > public.portal_legal_today()
    )
  );

  return rev.id;
end;
$$;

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
end;
$function$;

commit;
