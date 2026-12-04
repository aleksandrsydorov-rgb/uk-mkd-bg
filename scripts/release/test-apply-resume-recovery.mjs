/**
 * Safe-env test of apply+record stop/resume (throwaway DB, not firstrun/prod).
 * Does not mutate the working firstrun database.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderSafeApplyScript } from './upgradePackLib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DB_CONTAINER = process.env.REHEARSAL_DB_CONTAINER || 'supabase_db_amadeus11-rc8-firstrun-e2e';
const DB = 'apply_resume_harness';
const work = path.join(root, 'tmp', 'apply_resume_harness_pkg');

function sh(args, input) {
  return execFileSync('docker', args, {
    input: input || undefined,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
}

function psql(db, sql) {
  return sh(
    ['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', db, '-v', 'ON_ERROR_STOP=1', '-f', '-'],
    sql.endsWith('\n') ? sql : `${sql}\n`,
  );
}

function psqlAt(db, sql) {
  return sh(
    ['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', db, '-Atc', sql],
  ).trim();
}

// 1) Packer placeholder substitution must leave no __MIG_LINES__
const rendered = renderSafeApplyScript({
  templatePath: path.join(root, 'scripts', 'release', 'apply-migrations-safe.sh.template'),
  expectedRef: 'qxtvybxcctqplhxjtyhh',
  countBefore: 372,
  countAfter: 376,
  props: 115,
  baseVersion: '20261130354900',
  migFiles: [
    '20261130355000_fix_complex_branding_storage_rls.sql',
    '20261130355100_support_fee_quantity_basis.sql',
    '20261130355200_support_fee_quantity_basis_publish.sql',
    '20261130355300_fix_first_run_publish_quantity_basis.sql',
  ],
});
if (rendered.includes('__MIG_LINES__') || !rendered.includes('20261130355000_fix_complex_branding_storage_rls.sql')) {
  throw new Error('renderSafeApplyScript placeholder failure');
}
console.log('PLACEHOLDER_OK');

// 2) Throwaway DB: stop-on-error + skip resume
sh(['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
  `select pg_terminate_backend(pid) from pg_stat_activity where datname='${DB}' and pid <> pg_backend_pid();`]);
sh(['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
  `drop database if exists ${DB};`]);
sh(['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
  `create database ${DB};`]);

psql(
  DB,
  `
create schema if not exists supabase_migrations;
create table supabase_migrations.schema_migrations (
  version text primary key
);
create table public.marker(id int primary key, note text);
`,
);

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(path.join(work, 'migrations'), { recursive: true });
fs.writeFileSync(
  path.join(work, 'migrations', '20260101000001_ok.sql'),
  `begin;\ninsert into public.marker(id, note) values (1, 'ok');\ncommit;\n`,
);
fs.writeFileSync(
  path.join(work, 'migrations', '20260101000002_fail.sql'),
  `begin;\ninsert into public.marker(id, note) values (2, 'should-not-commit');\nselect 1/0;\ncommit;\n`,
);

const MIGS = [
  '20260101000001:20260101000001_ok.sql',
  '20260101000002:20260101000002_fail.sql',
];

function versionApplied(ver) {
  return psqlAt(DB, `select exists(select 1 from supabase_migrations.schema_migrations where version='${ver}')`);
}

function applyLoop() {
  for (const entry of MIGS) {
    const ver = entry.split(':')[0];
    const name = entry.split(':')[1];
    if (versionApplied(ver) === 't') {
      console.log('SKIP_ALREADY_APPLIED', ver);
      continue;
    }
    console.log('APPLY', ver);
    try {
      psql(DB, fs.readFileSync(path.join(work, 'migrations', name), 'utf8'));
    } catch {
      console.log(`STOPPED_AT=${ver} phase=apply`);
      return { stoppedAt: ver };
    }
    psql(DB, `insert into supabase_migrations.schema_migrations(version) values ('${ver}') on conflict do nothing;`);
    console.log('RECORD', ver);
  }
  return { stoppedAt: null };
}

const first = applyLoop();
if (first.stoppedAt !== '20260101000002') throw new Error(`expected stop at fail mig, got ${first.stoppedAt}`);
if (versionApplied('20260101000001') !== 't') throw new Error('ok mig not recorded');
if (versionApplied('20260101000002') !== 'f') throw new Error('fail mig must not be recorded');
if (psqlAt(DB, `select count(*) from public.marker`) !== '1') throw new Error('fail mig leaked rows');

// Fix fail migration, resume
fs.writeFileSync(
  path.join(work, 'migrations', '20260101000002_fail.sql'),
  `begin;\ninsert into public.marker(id, note) values (2, 'fixed');\ncommit;\n`,
);
const second = applyLoop();
if (second.stoppedAt !== null) throw new Error(`resume should complete, stoppedAt=${second.stoppedAt}`);
if (versionApplied('20260101000002') !== 't') throw new Error('fixed mig not recorded');
if (psqlAt(DB, `select count(*) from public.marker`) !== '2') throw new Error('expected 2 marker rows');

sh(['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
  `select pg_terminate_backend(pid) from pg_stat_activity where datname='${DB}' and pid <> pg_backend_pid();`]);
sh(['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
  `drop database if exists ${DB};`]);

console.log(JSON.stringify({ ok: true, recovery: 'stop-on-error + SKIP_ALREADY_APPLIED resume' }, null, 2));
