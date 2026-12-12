-- Allow admins to permanently delete a draft legal revision (not published).


begin;

create or replace function public.portal_legal_admin_delete_draft(p_revision_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  rev public.portal_legal_revisions%rowtype;
  ident record;
begin
  perform public.portal_legal_assert_publish();
  select * into ident from public.portal_legal_admin_identity();

  select * into rev
  from public.portal_legal_revisions
  where id = p_revision_id
  for update;

  if rev.id is null then
    raise exception 'portal_legal_not_found' using errcode = 'P0002';
  end if;
  if rev.status <> 'draft' then
    raise exception 'portal_legal_not_draft' using errcode = '42501';
  end if;

  insert into public.portal_legal_audit (
    complex_id, actor_user_id, actor_email, actor_role, action, revision_id, detail
  ) values (
    public.portal_legal_complex_id(),
    ident.user_id,
    ident.email,
    ident.actor_role,
    'delete_draft',
    rev.id,
    jsonb_build_object(
      'document_kind', rev.document_kind,
      'revision_number', rev.revision_number,
      'effective_on', rev.effective_on
    )
  );

  delete from public.portal_legal_attachments where revision_id = rev.id;
  delete from public.portal_legal_texts where revision_id = rev.id;
  delete from public.portal_legal_revisions where id = rev.id and status = 'draft';

  if not found then
    raise exception 'portal_legal_not_draft' using errcode = '42501';
  end if;

  return rev.id;
end;
$$;

revoke all on function public.portal_legal_admin_delete_draft(uuid) from public, anon;
grant execute on function public.portal_legal_admin_delete_draft(uuid) to authenticated;

commit;
