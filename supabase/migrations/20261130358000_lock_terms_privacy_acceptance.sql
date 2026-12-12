-- Terms always require owner acceptance; privacy always offers acknowledgement.
-- Admin UI no longer exposes toggles; publish ignores caller flags for these kinds.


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

  -- Locked by document kind (p_acceptance_required / p_offer_acknowledgement ignored).
  accept_flag := rev.document_kind = 'portal_terms';
  offer_flag := rev.document_kind = 'privacy';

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

commit;
