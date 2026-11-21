-- Align apartment_pets with registry / apartment-card UX.
-- Fresh baseline created kind/name/note; app inserts species/chip_no/passport_no/notes.
-- Idempotent: keep existing rows; backfill from legacy columns when present.

begin;

alter table public.apartment_pets
  add column if not exists species text,
  add column if not exists chip_no text,
  add column if not exists passport_no text,
  add column if not exists notes text,
  add column if not exists is_taken_to_public_places boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'apartment_pets'
      and column_name = 'kind'
  ) then
    execute $u$
      update public.apartment_pets
      set species = coalesce(nullif(btrim(species), ''), nullif(btrim(kind), ''), 'dog')
      where species is null or btrim(species) = ''
    $u$;
  else
    update public.apartment_pets
    set species = coalesce(nullif(btrim(species), ''), 'dog')
    where species is null or btrim(species) = '';
  end if;

  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'apartment_pets'
      and column_name = 'note'
  ) then
    execute $u$
      update public.apartment_pets
      set notes = coalesce(notes, note)
      where notes is null and note is not null
    $u$;
  end if;
end $$;

update public.apartment_pets
set species = 'dog'
where species is null or btrim(species) = '';

alter table public.apartment_pets
  alter column species set default 'dog';

alter table public.apartment_pets
  alter column species set not null;

comment on column public.apartment_pets.species is
  'Pet species: dog | cat | other.';
comment on column public.apartment_pets.chip_no is
  'Microchip number when applicable.';
comment on column public.apartment_pets.passport_no is
  'Veterinary medical passport number when applicable (dogs). Not a human ID.';
comment on column public.apartment_pets.notes is
  'Optional free-text note about the pet.';
comment on column public.apartment_pets.is_taken_to_public_places is
  'Whether the pet is taken to common/public areas of the building.';

notify pgrst, 'reload schema';

commit;
