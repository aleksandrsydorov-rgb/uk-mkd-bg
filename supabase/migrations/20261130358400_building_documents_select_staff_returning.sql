-- building_documents: INSERT … RETURNING failed for staff because SELECT policy
-- only called STABLE can_read_building_document(id), which often cannot see the
-- in-flight row → "new row violates row-level security policy".
-- Staff governance may read all rows directly; owners/guests keep can_read_*.

begin;

drop policy if exists building_documents_select on public.building_documents;
create policy building_documents_select
on public.building_documents
for select
to authenticated
using (
  public.can_manage_building_governance()
  or public.can_read_building_document(id)
);

-- Keep insert/delete helpers schema-qualified (same search_path caveat).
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

commit;
