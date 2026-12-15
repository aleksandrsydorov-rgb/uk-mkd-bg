-- Greenfield installs must not inherit Amadeus legal complex name.
-- Historical migrations that seeded 'Амадеус XI' stay untouched.
-- Production Amadeus (has properties) keeps its existing name.

begin;

create or replace function public.portal_legal_capture_installation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  display_name text;
begin
  display_name := nullif(
    trim(coalesce(new.display_name, new.complex_name, '')),
    ''
  );
  if display_name is null or lower(display_name) in ('local installation', 'default') then
    display_name := 'Complex';
  end if;
  insert into public.portal_legal_complex (id, name)
  values (new.id, display_name)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.portal_legal_capture_installation() from public, anon, authenticated;

update public.portal_legal_complex as plc
set name = 'Complex'
where plc.name in ('Амадеус XI', 'Amadeus XI', 'AMADEUS 11', 'Amadeus 11')
  and not exists (select 1 from public.properties limit 1);

commit;
