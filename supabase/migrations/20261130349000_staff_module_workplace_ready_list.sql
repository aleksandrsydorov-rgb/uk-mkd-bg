-- =============================================================================
-- Staff-safe module workplace readiness (read-only).
-- Engineers/cleaners need water/electricity nav readiness without
-- admin_list_module_lifecycle (module_setup admin assert).
-- Does NOT grant lifecycle transition / setup admin rights.
-- =============================================================================

begin;

create or replace function public.list_staff_module_workplace_ready(
  p_module_keys text[] default array['water', 'electricity']
)
returns table (
  module_key text,
  workplace_ready boolean,
  building_enabled boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_keys text[];
  v_key text;
begin
  if not public.is_staff() then
    return;
  end if;

  v_keys := coalesce(p_module_keys, array['water', 'electricity']::text[]);
  if cardinality(v_keys) is null or cardinality(v_keys) = 0 then
    v_keys := array['water', 'electricity']::text[];
  end if;

  foreach v_key in array v_keys
  loop
    v_key := nullif(btrim(coalesce(v_key, '')), '');
    if v_key is null then
      continue;
    end if;

    module_key := v_key;
    building_enabled := exists (
      select 1
      from public.building_modules as bm
      where bm.module_key = v_key
        and bm.enabled is true
    );
    workplace_ready := public.building_module_workplace_ready(v_key);
    return next;
  end loop;
end;
$fn$;

revoke all on function public.list_staff_module_workplace_ready(text[])
  from public, anon;
grant execute on function public.list_staff_module_workplace_ready(text[])
  to authenticated;
grant execute on function public.list_staff_module_workplace_ready(text[])
  to service_role;

comment on function public.list_staff_module_workplace_ready(text[]) is
  'Read-only workplace readiness for staff (water/electricity etc). No lifecycle admin rights.';

commit;
