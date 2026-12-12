-- Restore publish/archive RPCs for building_documents (were only in legacy hotfix).
-- Client has no UPDATE grant; status changes go through SECURITY DEFINER.

begin;

create or replace function public.archive_building_document(p_document_id uuid)
returns public.building_documents
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.building_documents;
begin
  if not public.can_manage_building_governance() then
    raise exception 'archive_building_document: not allowed' using errcode = '42501';
  end if;

  update public.building_documents as d
     set status = 'archived'
   where d.id = p_document_id
     and d.status in ('published', 'draft')
  returning d.* into v_row;

  if not found then
    raise exception 'archive_building_document: document not found' using errcode = 'P0002';
  end if;
  return v_row;
end;
$fn$;

create or replace function public.publish_building_document(p_document_id uuid)
returns public.building_documents
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.building_documents;
begin
  if not public.can_manage_building_governance() then
    raise exception 'publish_building_document: not allowed' using errcode = '42501';
  end if;

  update public.building_documents as d
     set status = 'published',
         published_at = coalesce(d.published_at, now()),
         published_by_email = coalesce(d.published_by_email, auth.email())
   where d.id = p_document_id
     and d.status = 'draft'
  returning d.* into v_row;

  if not found then
    raise exception 'publish_building_document: draft not found' using errcode = 'P0002';
  end if;
  return v_row;
end;
$fn$;

revoke all on function public.archive_building_document(uuid) from public, anon;
revoke all on function public.publish_building_document(uuid) from public, anon;
grant execute on function public.archive_building_document(uuid) to authenticated;
grant execute on function public.publish_building_document(uuid) to authenticated;

comment on function public.publish_building_document(uuid) is
  'Staff: draft → published. Requires can_manage_building_governance.';
comment on function public.archive_building_document(uuid) is
  'Staff: published/draft → archived. Requires can_manage_building_governance.';

notify pgrst, 'reload schema';

commit;
