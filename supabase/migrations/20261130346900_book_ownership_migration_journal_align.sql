-- Align supabase_migrations journal with Book/ownership SQL already present
-- on firstrun (:3078 → kong :55021 → db amadeus11-rc8-firstrun-e2e).
--
-- Background: migrations 20261130346100–20261130346800 were applied via
-- direct psql / iterative CREATE OR REPLACE during UX work, but only
-- 459–460 were recorded in schema_migrations. Live objects already match
-- the on-disk files (guards, approve, legacy access, vote-weight gates,
-- approve-without-ideal). This migration does NOT re-run data UPDATEs and
-- does NOT rewrite those files — it only records the versions after
-- asserting the expected objects exist.
--
-- Safe on fresh installs: inserts are no-ops when the version row exists.

begin;

do $$
begin
  if to_regclass('public.property_owner_access_email_changes') is null then
    raise exception 'journal_align: missing property_owner_access_email_changes (461)';
  end if;
  if not exists (
    select 1 from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname = 'admin_request_owner_access_email_change'
  ) then
    raise exception 'journal_align: missing admin_request_owner_access_email_change (461)';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname = 'admin_save_property_book_card_owners'
      and position('email_change_blocked' in pg_get_functiondef(p.oid)) > 0
  ) then
    raise exception 'journal_align: card-save email guard missing (461)';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'properties'
      and column_name = 'book_card_approved_at'
  ) then
    raise exception 'journal_align: missing book_card_approved_at (464)';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'properties'
      and column_name = 'book_card_legacy_access'
  ) then
    raise exception 'journal_align: missing book_card_legacy_access (467)';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname = 'gm_freeze_voting_snapshot'
      and position('skipped_missing_object_ideal' in pg_get_functiondef(p.oid)) > 0
  ) then
    raise exception 'journal_align: freeze null-ideal skip missing (466)';
  end if;
  if not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname = 'admin_approve_property_book_card'
      and position('v_warn_filtered' in pg_get_functiondef(p.oid)) > 0
  ) then
    raise exception 'journal_align: approve-without-ideal filter missing (468)';
  end if;
  if exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname = 'property_book_owner_row_access_ready'
      and position('ideal_parts_percent is null' in pg_get_functiondef(p.oid)) > 0
  ) then
    raise exception 'journal_align: access_ready still requires ideal (pre-468)';
  end if;
end;
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
select v.version, v.name, array[]::text[]
from (
  values
    ('20261130346100', 'ownership_card_guards_and_access_email'),
    ('20261130346200', 'replace_owners_invite_gate'),
    ('20261130346300', 'legal_rep_access_email_invite_gate'),
    ('20261130346400', 'property_book_card_approval'),
    ('20261130346500', 'property_book_card_approval_rpc_expose'),
    ('20261130346600', 'gm_freeze_skip_null_ideal_vote_weight'),
    ('20261130346700', 'book_card_one_time_approve_legacy_access'),
    ('20261130346800', 'book_approve_without_object_ideal')
) as v(version, name)
where not exists (
  select 1
  from supabase_migrations.schema_migrations as m
  where m.version = v.version
);

insert into supabase_migrations.schema_migrations (version, name, statements)
select '20261130346900', 'book_ownership_migration_journal_align', array[]::text[]
where not exists (
  select 1 from supabase_migrations.schema_migrations where version = '20261130346900'
);

commit;
