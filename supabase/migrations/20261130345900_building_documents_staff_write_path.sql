-- =============================================================================
-- Restore signed-in administration write path for public.building_documents.
--
-- With Auto Expose OFF, authenticated only had SELECT. Ownership-transfer
-- approval (and Documents / Stage3 evidence) insert draft rows as the signed-in
-- admin via the browser client — not service_role. Storage already allows
-- INSERT when can_manage_building_governance(); the table grant was missing, so
-- PostgREST returned 42501 "permission denied for table building_documents"
-- before admin_approve_owner_transfer ran.
--
-- Observed approve failure required INSERT. DELETE is kept for draft cleanup in
-- Documents UI / failed supporting-doc attempts. UPDATE is not granted: publish
-- and archive use SECURITY DEFINER RPCs. See also 20261130346000 tighten.
-- Does NOT grant to anon/public. Keeps owner-extract INSERT policy.
-- =============================================================================

begin;

grant select, insert, delete on table public.building_documents to authenticated;

-- Staff (администрация) may insert draft/other governance documents.
drop policy if exists building_documents_staff_insert on public.building_documents;
create policy building_documents_staff_insert
on public.building_documents
for insert
to authenticated
with check (public.can_manage_building_governance());

-- Staff may delete draft rows (Documents UI removes failed/orphan drafts).
drop policy if exists building_documents_staff_delete on public.building_documents;
create policy building_documents_staff_delete
on public.building_documents
for delete
to authenticated
using (
  public.can_manage_building_governance()
  and status = 'draft'
);

commit;
