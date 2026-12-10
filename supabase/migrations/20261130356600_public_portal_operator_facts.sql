-- Public imprint for /legal/operator and site footer:
-- UK requisites come from first-run / building profile (platform_installations).
-- No bank accounts or internal-only fields.

begin;

create or replace function public.public_portal_operator_facts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_id uuid;
  v_inst public.platform_installations%rowtype;
begin
  v_id := public.first_run_default_installation_id();
  if v_id is null then
    return null;
  end if;

  select * into v_inst
  from public.platform_installations as i
  where i.id = v_id;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'complex_display_name',
      coalesce(
        nullif(btrim(coalesce(v_inst.display_name, '')), ''),
        nullif(btrim(coalesce(v_inst.complex_name, '')), '')
      ),
    'complex_address', nullif(btrim(coalesce(v_inst.address, '')), ''),
    'apartment_count', v_inst.apartment_count,
    'operator_name', nullif(btrim(coalesce(v_inst.mgmt_legal_name, '')), ''),
    'legal_form', nullif(btrim(coalesce(v_inst.mgmt_legal_form, '')), ''),
    'registration_country',
      nullif(btrim(coalesce(v_inst.mgmt_registration_country, '')), ''),
    'eik', nullif(btrim(coalesce(v_inst.mgmt_registration_number, '')), ''),
    'vat_registered', coalesce(v_inst.mgmt_vat_registered, false),
    'vat_number', nullif(btrim(coalesce(v_inst.mgmt_vat_number, '')), ''),
    'manager', nullif(btrim(coalesce(v_inst.mgmt_representative_name, '')), ''),
    'manager_title',
      nullif(btrim(coalesce(v_inst.mgmt_representative_title, '')), ''),
    'registered_address',
      nullif(btrim(coalesce(v_inst.mgmt_registered_address, '')), ''),
    'correspondence_address',
      nullif(btrim(coalesce(v_inst.mgmt_correspondence_address, '')), ''),
    'phone',
      coalesce(
        nullif(btrim(coalesce(v_inst.mgmt_phone, '')), ''),
        nullif(btrim(coalesce(v_inst.contact_phone, '')), '')
      ),
    'email',
      coalesce(
        nullif(btrim(coalesce(v_inst.mgmt_email, '')), ''),
        nullif(btrim(coalesce(v_inst.contact_email, '')), '')
      )
  );
end;
$fn$;

revoke all on function public.public_portal_operator_facts() from public;
grant execute on function public.public_portal_operator_facts() to anon;
grant execute on function public.public_portal_operator_facts() to authenticated;

commit;
