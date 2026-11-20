-- =============================================================================
-- Tighten building_documents staff write path.
-- Observed approve failure needed INSERT only. Client UPDATE of building_documents
-- is unused (publish/archive go through SECURITY DEFINER RPCs). Keep DELETE for
-- draft cleanup in Documents UI and failed supporting-doc attempts.
-- Also add a narrow admin cleanup RPC for unlinked attempt artifacts.
-- =============================================================================

begin;

-- Live DBs that applied the wider 20261130345900 grant.
revoke update on table public.building_documents from authenticated;
drop policy if exists building_documents_staff_update on public.building_documents;

-- Ensure INSERT + DELETE remain (idempotent with 459).
grant select, insert, delete on table public.building_documents to authenticated;

drop policy if exists building_documents_staff_insert on public.building_documents;
create policy building_documents_staff_insert
on public.building_documents
for insert
to authenticated
with check (public.can_manage_building_governance());

drop policy if exists building_documents_staff_delete on public.building_documents;
create policy building_documents_staff_delete
on public.building_documents
for delete
to authenticated
using (
  public.can_manage_building_governance()
  and status = 'draft'
);

create or replace function public.admin_cleanup_unlinked_building_document_attempt(
  p_document_id uuid,
  p_storage_path text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_path text := nullif(btrim(coalesce(p_storage_path, '')), '');
  v_doc public.building_documents%rowtype;
  v_refs integer := 0;
  v_deleted_doc boolean := false;
  v_deleted_storage boolean := false;
begin
  if not public.can_manage_building_governance() then
    raise exception 'admin_cleanup_unlinked_building_document_attempt: not allowed'
      using errcode = '42501';
  end if;

  if v_path is null
     or v_path !~ '^(documents|meetings)/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.[a-z0-9]{1,8}$'
  then
    raise exception 'admin_cleanup_unlinked_building_document_attempt: invalid storage path'
      using errcode = '22023';
  end if;

  -- Never remove a path that is already linked to durable business records.
  select
    (select count(*)::integer from public.owner_transfers t where t.supporting_document_path = v_path)
    + (select count(*)::integer from public.ownership_admin_corrections c where c.evidence_document_path = v_path)
    + (select count(*)::integer from public.property_book_extracts e where e.storage_path = v_path
        or (p_document_id is not null and e.building_document_id = p_document_id))
    + (select count(*)::integer from public.legal_entity_representatives r where r.supporting_document_path = v_path)
    + (select count(*)::integer from public.property_registry_people p where p.death_document_path = v_path)
    + (select count(*)::integer from public.general_meeting_files f
        where p_document_id is not null and f.document_id = p_document_id)
    + (select count(*)::integer from public.inventory_documents i where i.storage_path = v_path)
    + (select count(*)::integer from public.payment_receipts pr where pr.storage_path = v_path)
    + (select count(*)::integer from public.portal_legal_attachments a where a.storage_path = v_path)
  into v_refs;

  if v_refs > 0 then
    return jsonb_build_object(
      'ok', false,
      'reason', 'referenced',
      'refs', v_refs,
      'deleted_doc', false,
      'deleted_storage', false
    );
  end if;

  if p_document_id is not null then
    select d.* into v_doc
    from public.building_documents as d
    where d.id = p_document_id
    for update;

    if found then
      if v_doc.storage_path is distinct from v_path then
        return jsonb_build_object(
          'ok', false,
          'reason', 'path_mismatch',
          'deleted_doc', false,
          'deleted_storage', false
        );
      end if;
      if v_doc.status is distinct from 'draft' then
        return jsonb_build_object(
          'ok', false,
          'reason', 'not_draft',
          'deleted_doc', false,
          'deleted_storage', false
        );
      end if;

      delete from public.building_documents as d where d.id = p_document_id;
      v_deleted_doc := true;
    end if;
  end if;

  -- Storage.objects cannot be deleted via SQL (protect_delete trigger).
  -- Tell the caller whether the Storage API may safely remove this path.
  if exists (
    select 1 from public.building_documents as d where d.storage_path = v_path
  ) then
    return jsonb_build_object(
      'ok', true,
      'reason', 'doc_row_remains',
      'deleted_doc', v_deleted_doc,
      'storage_safe_to_remove', false
    );
  end if;

  v_deleted_storage := exists (
    select 1
    from storage.objects as o
    where o.bucket_id = 'building-documents'
      and o.name = v_path
  );

  return jsonb_build_object(
    'ok', true,
    'reason', 'cleaned',
    'deleted_doc', v_deleted_doc,
    'storage_safe_to_remove', v_deleted_storage
  );
end;
$fn$;

revoke all on function public.admin_cleanup_unlinked_building_document_attempt(uuid, text)
  from public, anon;
grant execute on function public.admin_cleanup_unlinked_building_document_attempt(uuid, text)
  to authenticated;

commit;
