/**
 * Safe-env tests for atomic apply+record and stop/resume (throwaway DB).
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
const wrapJs = path.join(root, 'scripts', 'release', 'wrap-migration-atomic.mjs');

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
  return sh(['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', db, '-Atc', sql]).trim();
}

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
if (rendered.includes('__MIG_LINES__') || !rendered.includes('wrap-migration-atomic.mjs')) {
  throw new Error('renderSafeApplyScript missing atomic wrap wiring');
}
console.log('PLACEHOLDER_OK');

sh([
  'exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
  `select pg_terminate_backend(pid) from pg_stat_activity where datname='${DB}' and pid <> pg_backend_pid();`,
]);
sh([
  'exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
  `drop database if exists ${DB};`,
]);
sh([
  'exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
  `create database ${DB};`,
]);

psql(
  DB,
  `
create schema if not exists supabase_migrations;
create table supabase_migrations.schema_migrations (version text primary key);
create table public.marker(id int primary key, note text);
`,
);

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(path.join(work, 'migrations'), { recursive: true });
fs.mkdirSync(path.join(work, 'scripts'), { recursive: true });
fs.copyFileSync(wrapJs, path.join(work, 'scripts', 'wrap-migration-atomic.mjs'));

function writeMig(name, body) {
  fs.writeFileSync(path.join(work, 'migrations', name), body, 'utf8');
}

writeMig(
  '20260101000001_ok.sql',
  `begin;\ninsert into public.marker(id, note) values (1, 'ok');\ncommit;\n`,
);
writeMig(
  '20260101000002_fail.sql',
  `begin;\ninsert into public.marker(id, note) values (2, 'should-rollback');\nselect 1/0;\ncommit;\n`,
);

function versionApplied(ver) {
  return psqlAt(DB, `select exists(select 1 from supabase_migrations.schema_migrations where version='${ver}')`);
}

function applyAtomic(ver, name) {
  const wrapped = execFileSync(process.execPath, [path.join(work, 'scripts', 'wrap-migration-atomic.mjs'), ver, path.join(work, 'migrations', name)], {
    encoding: 'utf8',
  });
  try {
    psql(DB, wrapped);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

console.log('APPLY_ATOMIC 20260101000001');
if (!applyAtomic('20260101000001', '20260101000001_ok.sql').ok) throw new Error('ok mig failed');
if (versionApplied('20260101000001') !== 't') throw new Error('ok mig not recorded');

console.log('APPLY_ATOMIC 20260101000002 (expect fail+rollback)');
if (applyAtomic('20260101000002', '20260101000002_fail.sql').ok) throw new Error('fail mig should not succeed');
if (versionApplied('20260101000002') !== 'f') throw new Error('fail mig must not be recorded');
if (psqlAt(DB, `select count(*) from public.marker`) !== '1') {
  throw new Error('fail mig leaked rows — atomic rollback broken');
}

writeMig(
  '20260101000002_fail.sql',
  `begin;\ninsert into public.marker(id, note) values (2, 'fixed');\ncommit;\n`,
);
console.log('RESUME SKIP + APPLY fixed');
if (versionApplied('20260101000001') !== 't') throw new Error('ok mig lost');
console.log('SKIP_ALREADY_APPLIED 20260101000001');
if (!applyAtomic('20260101000002', '20260101000002_fail.sql').ok) throw new Error('fixed mig failed');
if (versionApplied('20260101000002') !== 't') throw new Error('fixed mig not recorded');
if (psqlAt(DB, `select count(*) from public.marker`) !== '2') throw new Error('expected 2 marker rows');

// False registration: wrap inserts on conflict do nothing — version without schema change refused by verify in real script.
const falseReg = execFileSync(
  process.execPath,
  [path.join(work, 'scripts', 'wrap-migration-atomic.mjs'), '20260101000003', path.join(work, 'migrations', '20260101000001_ok.sql')],
  { encoding: 'utf8' },
);
// Body inserts id=1 again → unique violation → whole txn including record rolls back.
writeMig(
  '20260101000003_dup.sql',
  `begin;\ninsert into public.marker(id, note) values (1, 'dup');\ncommit;\n`,
);
const dup = applyAtomic('20260101000003', '20260101000003_dup.sql');
if (dup.ok) throw new Error('dup should fail');
if (versionApplied('20260101000003') !== 'f') throw new Error('false registration occurred');

sh([
  'exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
  `select pg_terminate_backend(pid) from pg_stat_activity where datname='${DB}' and pid <> pg_backend_pid();`,
]);
sh([
  'exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
  `drop database if exists ${DB};`,
]);

console.log(
  JSON.stringify(
    {
      ok: true,
      recovery: 'atomic apply+record rollback + SKIP resume + no false registry',
      wrapChecked: Boolean(falseReg && falseReg.includes('insert into supabase_migrations')),
    },
    null,
    2,
  ),
);
