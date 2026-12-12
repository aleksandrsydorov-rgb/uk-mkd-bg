/**
 * Isolated scenarios for migration 58100 budget line cleanup predicates.
 * Uses a disposable DB on the firstrun Postgres container — not production.
 *
 * Usage: node scripts/release/verify-budget-58100-scenarios.mjs
 */
import { execFileSync } from 'node:child_process';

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

console.log('PREPARE', HARNESS);
sh([
  'docker', 'exec', '-i', DB,
  'psql', '-U', 'postgres', '-d', 'postgres', '-c',
  `drop database if exists ${HARNESS} with (force);`,
]);
sh([
  'docker', 'exec', '-i', DB,
  'psql', '-U', 'postgres', '-d', 'postgres', '-c',
  `create database ${HARNESS};`,
]);

psqlFile(`
create table public.budget_categories (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name_ru text not null,
  name_en text not null default '',
  name_bg text not null default '',
  sort_order integer not null default 0,
  active boolean not null default true,
  counts_in_complex_budget boolean not null default true
);
create table public.budget_years (
  id uuid primary key default gen_random_uuid(),
  calendar_year integer not null unique,
  status text not null default 'draft'
);
create table public.budget_lines (
  id uuid primary key default gen_random_uuid(),
  year_id uuid not null references public.budget_years(id) on delete cascade,
  category_id uuid not null references public.budget_categories(id) on delete restrict,
  planned_amount_eur numeric(14,2) not null default 0,
  note text,
  unique (year_id, category_id)
);
create table public.budget_adjustments (
  id uuid primary key default gen_random_uuid(),
  year_id uuid not null references public.budget_years(id) on delete cascade,
  category_id uuid not null references public.budget_categories(id) on delete restrict,
  amount_eur numeric(14,2) not null,
  reason text not null
);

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

psqlFile(`
-- Auto-seed shape on reserved codes + placeholder
insert into budget_lines (year_id, category_id, planned_amount_eur)
select '${yearId}', id, 0 from budget_categories
where code in ('maintenance','cleaning','complex_unassigned');

-- Import / admin zeros on non-seed codes (must remain)
insert into budget_lines (year_id, category_id, planned_amount_eur)
select '${yearId}', id, 0 from budget_categories where code = 'usr_import_zero';
insert into budget_lines (year_id, category_id, planned_amount_eur)
select '${yearId}', id, 0 from budget_categories where code = 'usr_admin_zero';

-- Non-zero on seed code (must remain; category stays active)
insert into budget_lines (year_id, category_id, planned_amount_eur, note)
select '${yearId}', id, 150, 'from import' from budget_categories where code = 'security';
`);

psqlFile(`
begin;
create temporary table _budget_seed_codes (code text primary key) on commit drop;
insert into _budget_seed_codes (code) values
  ('maintenance'),('cleaning'),('security'),('repairs'),('utilities_common'),
  ('management'),('other'),('1.10'),('svc_cctv'),('svc_guard_post'),
  ('svc_hall_clean'),('svc_reserve'),('ops_reserve');

delete from public.budget_lines as l
using public.budget_categories as c
where l.category_id = c.id
  and c.code in (select s.code from _budget_seed_codes as s)
  and coalesce(l.planned_amount_eur, 0) = 0
  and nullif(btrim(coalesce(l.note, '')), '') is null
  and not exists (
    select 1 from public.budget_adjustments as a
    where a.year_id = l.year_id and a.category_id = l.category_id
  );

delete from public.budget_lines as l
using public.budget_categories as c
where l.category_id = c.id
  and c.code = 'complex_unassigned'
  and coalesce(l.planned_amount_eur, 0) = 0
  and nullif(btrim(coalesce(l.note, '')), '') is null
  and not exists (
    select 1 from public.budget_adjustments as a
    where a.year_id = l.year_id and a.category_id = l.category_id
  );

commit;
`);

const codes = psql(`
select string_agg(c.code || '=' || l.planned_amount_eur::text, ',' order by c.code)
from budget_lines l join budget_categories c on c.id = l.category_id
where l.year_id = '${yearId}'
`);
const flags = psql(`
select string_agg(code || '=' || active::text, ',' order by code)
from budget_categories
where code in ('maintenance','cleaning','security','client_expense','complex_unassigned')
`);

function has(codePrefix) {
  return codes.split(',').some((x) => x.startsWith(codePrefix));
}
function flag(code, active) {
  return flags.split(',').includes(`${code}=${active}`);
}

if (!has('usr_admin_zero=0')) throw new Error(`FAIL admin zero kept: ${codes}`);
if (!has('usr_import_zero=0')) throw new Error(`FAIL import zero kept: ${codes}`);
if (!has('security=150')) throw new Error(`FAIL seed non-zero kept: ${codes}`);
if (has('maintenance=')) throw new Error(`FAIL seed zero removed: ${codes}`);
if (has('cleaning=')) throw new Error(`FAIL seed zero removed: ${codes}`);
if (has('complex_unassigned=')) throw new Error(`FAIL unassigned plan zero removed: ${codes}`);
if (!flag('maintenance', true) || !flag('cleaning', true) || !flag('security', true)) {
  throw new Error(`FAIL seed categories must stay active for import: ${flags}`);
}
if (!flag('client_expense', true) || !flag('complex_unassigned', true)) {
  throw new Error(`FAIL UK placeholders active: ${flags}`);
}

console.log(JSON.stringify({ ok: true, codes, flags }, null, 2));
