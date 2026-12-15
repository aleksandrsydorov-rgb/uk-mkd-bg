-- Portal landing is an image-pack flag (NEXT_PUBLIC_PORTAL_LANDING), not an admin module.
-- Remove any leftover catalog/toggle rows from earlier experiments.

begin;

drop function if exists public.public_is_portal_landing_enabled();

delete from public.building_modules where module_key = 'portal_landing';
delete from public.module_catalog where module_key = 'portal_landing';

commit;
