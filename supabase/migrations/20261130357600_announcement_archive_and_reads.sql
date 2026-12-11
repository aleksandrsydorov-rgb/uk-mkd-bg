begin;

-- Archive announcements + per-owner read receipts + admin N/M stats.

alter table public.announcements
  add column if not exists archived_at timestamptz null;

comment on column public.announcements.archived_at is
  'When set, announcement is archived: hidden from owners/guests, kept for admin.';

create table if not exists public.announcement_reads (
  announcement_id bigint not null
    references public.announcements (id) on delete cascade,
  user_id uuid not null
    references auth.users (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

create index if not exists announcement_reads_user_idx
  on public.announcement_reads (user_id);

comment on table public.announcement_reads is
  'Owner (or guest with audience) acknowledged/opened an announcement.';

alter table public.announcement_reads enable row level security;

revoke all on table public.announcement_reads from public, anon;
grant select, insert on table public.announcement_reads to authenticated;

-- Owners see only their own reads; admin sees all.
drop policy if exists announcement_reads_select on public.announcement_reads;
create policy announcement_reads_select
on public.announcement_reads
for select
to authenticated
using (
  user_id = auth.uid()
  or public.has_staff_role('администрация')
);

drop policy if exists announcement_reads_insert on public.announcement_reads;
create policy announcement_reads_insert
on public.announcement_reads
for insert
to authenticated
with check (
  user_id = auth.uid()
  and exists (
    select 1
    from public.announcements as a
    where a.id = announcement_id
      and a.archived_at is null
  )
);

-- Owners/guests: only non-archived. Admin: all.
drop policy if exists announcements_owner_staff_select on public.announcements;
create policy announcements_owner_staff_select
on public.announcements
for select
to authenticated
using (
  public.has_staff_role('администрация')
  or (
    archived_at is null
    and (
      public.is_owner()
      or (
        guest_visible is true
        and exists (
          select 1
          from public.property_guest_accesses as g
          where g.status = 'active'
            and lower(btrim(g.email)) = lower(btrim(coalesce(auth.email(), '')))
            and g.valid_from <= now()
            and (g.valid_until is null or g.valid_until >= now())
            and coalesce((g.permissions ->> 'announcements.guest_audience')::boolean, false)
        )
      )
    )
  )
);

-- ---------------------------------------------------------------------------
-- Owner: mark announcement as read (idempotent upsert)
-- ---------------------------------------------------------------------------
create or replace function public.owner_mark_announcement_read(p_announcement_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'owner_mark_announcement_read: not authenticated'
      using errcode = '42501';
  end if;
  if p_announcement_id is null then
    raise exception 'owner_mark_announcement_read: id required'
      using errcode = '22023';
  end if;
  if not exists (
    select 1
    from public.announcements as a
    where a.id = p_announcement_id
      and a.archived_at is null
  ) then
    raise exception 'owner_mark_announcement_read: not found'
      using errcode = 'P0002';
  end if;
  if not (
    public.is_owner()
    or exists (
      select 1
      from public.announcements as a
      join public.property_guest_accesses as g
        on true
      where a.id = p_announcement_id
        and a.guest_visible is true
        and g.status = 'active'
        and lower(btrim(g.email)) = lower(btrim(coalesce(auth.email(), '')))
        and g.valid_from <= now()
        and (g.valid_until is null or g.valid_until >= now())
        and coalesce((g.permissions ->> 'announcements.guest_audience')::boolean, false)
    )
  ) then
    raise exception 'owner_mark_announcement_read: not allowed'
      using errcode = '42501';
  end if;

  insert into public.announcement_reads (announcement_id, user_id, read_at)
  values (p_announcement_id, v_uid, now())
  on conflict (announcement_id, user_id) do nothing;
end;
$fn$;

revoke all on function public.owner_mark_announcement_read(bigint) from public, anon;
grant execute on function public.owner_mark_announcement_read(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Owner: which of the visible announcements I have read
-- ---------------------------------------------------------------------------
create or replace function public.owner_list_my_announcement_reads()
returns table (
  announcement_id bigint,
  read_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $fn$
  select r.announcement_id, r.read_at
  from public.announcement_reads as r
  where r.user_id = auth.uid();
$fn$;

revoke all on function public.owner_list_my_announcement_reads() from public, anon;
grant execute on function public.owner_list_my_announcement_reads() to authenticated;

-- ---------------------------------------------------------------------------
-- Admin: archive / unarchive
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_announcement_archived(
  p_announcement_id bigint,
  p_archived boolean
)
returns public.announcements
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.announcements%rowtype;
begin
  if not public.has_staff_role('администрация') then
    raise exception 'admin_set_announcement_archived: not allowed'
      using errcode = '42501';
  end if;
  if p_announcement_id is null then
    raise exception 'admin_set_announcement_archived: id required'
      using errcode = '22023';
  end if;

  update public.announcements as a
     set archived_at = case
       when coalesce(p_archived, true) then coalesce(a.archived_at, now())
       else null
     end
   where a.id = p_announcement_id
  returning * into v_row;

  if not found then
    raise exception 'admin_set_announcement_archived: not found'
      using errcode = 'P0002';
  end if;
  return v_row;
end;
$fn$;

revoke all on function public.admin_set_announcement_archived(bigint, boolean) from public, anon;
grant execute on function public.admin_set_announcement_archived(bigint, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin: read stats N / M (M = distinct active owner users)
-- ---------------------------------------------------------------------------
create or replace function public.admin_announcement_read_stats()
returns table (
  announcement_id bigint,
  read_count integer,
  audience_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_audience integer;
begin
  if not public.has_staff_role('администрация') then
    raise exception 'admin_announcement_read_stats: not allowed'
      using errcode = '42501';
  end if;

  select count(distinct u.id)::int
  into v_audience
  from public.user_activation_link_base() as l
  join auth.users as u
    on public.user_activation_normalize_email(u.email) = l.email
  where l.link_state = 'ACCESS_ACTIVE';

  return query
  select
    a.id as announcement_id,
    coalesce((
      select count(*)::int
      from public.announcement_reads as r
      where r.announcement_id = a.id
    ), 0) as read_count,
    coalesce(v_audience, 0) as audience_count
  from public.announcements as a
  order by a.created_at desc;
end;
$fn$;

revoke all on function public.admin_announcement_read_stats() from public, anon;
grant execute on function public.admin_announcement_read_stats() to authenticated;

commit;
