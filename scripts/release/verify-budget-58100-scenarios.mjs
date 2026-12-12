/**
 * Budget 58100 safety scenarios.
 * Counterexample: imported cleaning with plan 0 / blank note / no adjustments
 * must survive — there is no provenance column to prove auto-seed.
 *
 * Usage: node scripts/release/verify-budget-58100-scenarios.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const migPath = path.join(root, 'supabase', 'migrations', '20261130358100_budget_plan_only_imported_lines.sql');
const DB = process.env.REHEARSAL_DB_CONTAINER || 'supabase_db_amadeus11-rc8-firstrun-e2e';
const HARNESS = 'budget_58100_harness';

function sh(args, opts = {}) {
  return execFileSync(args[0], args.slice(1), {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    ...opts,
  });
}

function psql(sql) {
  return sh([
    'docker', 'exec', '-i', DB,
    'psql', '-U', 'postgres', '-d', HARNESS,
    '-v', 'ON_ERROR_STOP=1', '-At', '-c', sql,
  ]).trim();
}

function psqlFile(sql) {
  return sh(
    ['docker', 'exec', '-i', DB, 'psql', '-U', 'postgres', '-d', HARNESS, '-v', 'ON_ERROR_STOP=1', '-f', '-'],
    { input: sql.endsWith('\n') ? sql : `${sql}\n` },
  );
}

const migSql = fs.readFileSync(migPath, 'utf8');
if (/delete\s+from\s+public\.budget_lines/i.test(migSql)) {
  throw new Error('FAIL migration must not DELETE budget_lines (no provenance)');
}
if (!/indistinguishable from an imported zero/i.test(migSql)) {
  throw new Error('FAIL migration must document import/auto-seed ambiguity');
}

console.log('PREPARE', HARNESS);
sh(['docker', 'exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-c',
  `drop database if exists ${HARNESS} with (force);`]);
sh(['docker', 'exec', '-i', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-c',
  `create database ${HARNESS};`]);

psqlFile(`
create table public.budget_categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name_ru text not null default '',
  name_en text not null default '',
  name_bg text not null default '',
  sort_order integer not null default 0,
  active boolean not null default true,
  counts_in_complex_budget boolean not null default true
);
create table public.budget_years (
  id uuid primary key default gen_random_uuid(),
  calendar_year integer not null unique,
  status text not null default 'draft',
  title text,
  created_by_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closing_result_eur numeric(14,2),
  carryover_applied_to_year_id uuid,
  carryover_from_prior_eur numeric(14,2) not null default 0,
  carryover_from_year_id uuid
);
create table public.budget_lines (
  id uuid primary key default gen_random_uuid(),
  year_id uuid not null references public.budget_years(id) on delete cascade,
  category_id uuid not null references public.budget_categories(id) on delete restrict,
  planned_amount_eur numeric(14,2) not null default 0,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (year_id, category_id)
);
create table public.budget_adjustments (
  id uuid primary key default gen_random_uuid(),
  year_id uuid not null references public.budget_years(id) on delete cascade,
  category_id uuid not null references public.budget_categories(id) on delete restrict,
  amount_eur numeric(14,2) not null,
  reason text not null default 'x'
);
create table public.uk_expenses (
  id bigserial primary key,
  budget_category_id uuid,
  amount numeric not null default 0,
  opening_import boolean default false,
  status text default 'опубликован',
  expense_date date default current_date,
  property_id bigint
);
create table public.properties (id bigint primary key);
create or replace function public.budget_assert_admin() returns void language plpgsql as $$ begin end; $$;
create or replace function public.budget_assert_module() returns void language plpgsql as $$ begin end; $$;
create or replace function public.has_staff_role(text) returns boolean language sql as $$ select true; $$;
create or replace function public.owns_property(bigint) returns boolean language sql as $$ select true; $$;
create or replace function public.uk_expense_counts_in_complex_budget(bigint, uuid) returns boolean language sql as $$ select true; $$;
create or replace function public.budget_is_expense_published(text) returns boolean language sql as $$ select true; $$;
create or replace function public.budget_expense_counts_in_operational_execution(boolean) returns boolean language sql as $$ select true; $$;

insert into public.budget_categories (code, name_ru, sort_order, counts_in_complex_budget) values
  ('maintenance', 'Содержание', 10, true),
  ('cleaning', 'Уборка', 20, true),
  ('security', 'Охрана', 30, true),
  ('usr_import_zero', 'Импорт ноль', 200, true),
  ('usr_admin_zero', 'Админ ноль', 210, true),
  ('client_expense', 'Расходы клиента', 95, false),
  ('complex_unassigned', 'Расходы комплекса (статья не назначена)', 96, true);

insert into public.budget_years (calendar_year, status) values (2099, 'draft');
`);

const yearId = psql(`select id from budget_years where calendar_year = 2099`);

// Counterexample: imported cleaning @ 0, blank note, no adjustments (same shape as auto-seed).
psqlFile(`
insert into budget_lines (year_id, category_id, planned_amount_eur, note)
select '${yearId}', id, 0, null from budget_categories where code = 'cleaning';
insert into budget_lines (year_id, category_id, planned_amount_eur)
select '${yearId}', id, 0 from budget_categories where code = 'maintenance';
insert into budget_lines (year_id, category_id, planned_amount_eur)
select '${yearId}', id, 0 from budget_categories where code in ('usr_import_zero','usr_admin_zero','complex_unassigned');
insert into budget_lines (year_id, category_id, planned_amount_eur, note)
select '${yearId}', id, 150, 'from import' from budget_categories where code = 'security';
`);

const beforeCleaning = psql(`
select count(*) from budget_lines l
join budget_categories c on c.id = l.category_id
where l.year_id = '${yearId}' and c.code = 'cleaning'
  and coalesce(l.planned_amount_eur,0)=0
  and nullif(btrim(coalesce(l.note,'')),'') is null
`);
if (beforeCleaning !== '1') throw new Error(`setup cleaning counterexample failed: ${beforeCleaning}`);

psqlFile(migSql);

const after = psql(`
select string_agg(c.code || '=' || l.planned_amount_eur::text, ',' order by c.code)
from budget_lines l join budget_categories c on c.id = l.category_id
where l.year_id = '${yearId}'
`);
function has(prefix) {
  return after.split(',').some((x) => x.startsWith(prefix));
}

if (!has('cleaning=0')) {
  throw new Error(`FAIL counterexample: imported cleaning@0 must survive migration: ${after}`);
}
if (!has('maintenance=0')) {
  throw new Error(`FAIL ambiguous seed-shaped maintenance@0 must not be mass-deleted: ${after}`);
}
if (!has('usr_import_zero=0') || !has('usr_admin_zero=0')) {
  throw new Error(`FAIL usr zero lines: ${after}`);
}
if (!has('security=150')) throw new Error(`FAIL non-zero seed line: ${after}`);
if (!has('complex_unassigned=0')) {
  throw new Error(`FAIL unassigned line must not be deleted without provenance: ${after}`);
}

const createDef = psql(`select pg_get_functiondef('public.admin_create_budget_year(integer, text)'::regprocedure)`);
if (/from public\.budget_categories as c where c\.active is true/i.test(createDef)) {
  throw new Error('FAIL admin_create_budget_year still auto-seeds active categories');
}

const execDef = psql(`select pg_get_functiondef('public.admin_budget_execution(uuid)'::regprocedure)`);
if (!/complex_unassigned/.test(execDef)) {
  throw new Error('FAIL execution must mention complex_unassigned exclusion');
}

console.log(JSON.stringify({
  ok: true,
  counterexample: 'imported cleaning@0 blank note preserved',
  noProvenanceColumn: true,
  noHistoricalDeletes: true,
  after,
}, null, 2));
