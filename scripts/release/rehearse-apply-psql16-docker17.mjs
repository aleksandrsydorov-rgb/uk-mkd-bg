/**
 * Isolated rehearsal of the READY apply_migrations_safe.sh on the
 * host-psql-16 → docker postgres:17 path (the VPS failure mode).
 *
 * Does not touch the working firstrun DB name "postgres".
 * Does not open new host ports.
 *
 * Usage: node scripts/release/rehearse-apply-psql16-docker17.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderSafeApplyScript, readPrecheckAssertions, readPostcheckAssertions, buildUpgradePostcheckSql } from './upgradePackLib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DB_CONTAINER = process.env.REHEARSAL_DB_CONTAINER || 'supabase_db_amadeus11-rc8-firstrun-e2e';
const DB = 'rehearsal_apply_fix';
const PKG = path.join(root, 'tmp', 'rehearsal_apply_fix_pkg');
const MIGS = [
  '20261130355000_fix_complex_branding_storage_rls.sql',
  '20261130355100_support_fee_quantity_basis.sql',
  '20261130355200_support_fee_quantity_basis_publish.sql',
  '20261130355300_fix_first_run_publish_quantity_basis.sql',
];

function sh(args, opts = {}) {
  return execFileSync(args[0], args.slice(1), {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
}

function psqlLocal(db, sql) {
  return sh(
    [
      'docker',
      'exec',
      '-i',
      DB_CONTAINER,
      'psql',
      '-U',
      'postgres',
      '-d',
      db,
      '-v',
      'ON_ERROR_STOP=1',
      '-f',
      '-',
    ],
    { input: sql.endsWith('\n') ? sql : `${sql}\n` },
  );
}

function psqlAt(db, sql) {
  return sh([
    'docker',
    'exec',
    '-i',
    DB_CONTAINER,
    'psql',
    '-U',
    'postgres',
    '-d',
    db,
    '-Atc',
    sql,
  ]).trim();
}

function writeLf(abs, body) {
  const text = String(body).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text.endsWith('\n') ? text : `${text}\n`, 'utf8');
}

console.log('PREPARE_DB', DB);
sh([
  'docker',
  'exec',
  '-i',
  DB_CONTAINER,
  'psql',
  '-U',
  'postgres',
  '-d',
  'postgres',
  '-v',
  'ON_ERROR_STOP=1',
  '-c',
  `select pg_terminate_backend(pid) from pg_stat_activity where datname='${DB}' and pid <> pg_backend_pid();`,
]);
sh([
  'docker',
  'exec',
  '-i',
  DB_CONTAINER,
  'psql',
  '-U',
  'postgres',
  '-d',
  'postgres',
  '-v',
  'ON_ERROR_STOP=1',
  '-c',
  `drop database if exists ${DB};`,
]);
sh([
  'docker',
  'exec',
  '-i',
  DB_CONTAINER,
  'psql',
  '-U',
  'postgres',
  '-d',
  'postgres',
  '-v',
  'ON_ERROR_STOP=1',
  '-c',
  `create database ${DB};`,
]);

// Selective dump/restore (avoid vault/realtime full-clone issues; do not use template postgres while busy).
sh([
  'docker',
  'exec',
  DB_CONTAINER,
  'bash',
  '-lc',
  [
    'set -euo pipefail',
    'pg_dump -U postgres -Fc --schema=public --schema=storage --schema=auth --schema=extensions --schema=supabase_migrations -f /tmp/rehearsal_apply_fix.dump postgres',
    `pg_restore -U postgres --no-owner --no-acl -d ${DB} /tmp/rehearsal_apply_fix.dump || true`,
    'rm -f /tmp/rehearsal_apply_fix.dump',
  ].join('\n'),
]);

// Strip package versions from registry and drop NEW objects those migrations add.
// Replaced functions may stay; migrations use CREATE OR REPLACE.
psqlLocal(
  DB,
  `
delete from supabase_migrations.schema_migrations
where version in ('20261130355000','20261130355100','20261130355200','20261130355300');

drop policy if exists complex_branding_select on storage.objects;
drop function if exists public.is_active_complex_logo_path(text);

alter table public.tariff_versions drop constraint if exists tariff_versions_quantity_basis_check;
alter table public.tariff_versions drop column if exists quantity_basis;
alter table public.support_fee_assessments drop constraint if exists support_fee_assessments_quantity_basis_snapshot_check;
alter table public.support_fee_assessments drop column if exists quantity_basis_snapshot;
alter table public.support_fee_assessments drop column if exists living_area_sqm_snapshot;
`,
);

// Grant staff SELECT for precheck (template copy may miss ACL nuances).
psqlLocal(DB, `grant select on public.staff to authenticated;`);

// Ensure base version present; pad registry to exactly 372 without using package versions.
psqlLocal(
  DB,
  `
insert into supabase_migrations.schema_migrations(version)
values ('20261130354900')
on conflict do nothing;
`,
);

const countNow = Number(psqlAt(DB, 'select count(*) from supabase_migrations.schema_migrations'));
if (countNow > 372) {
  throw new Error(`registry too large after strip: ${countNow}`);
}
if (countNow < 372) {
  const need = 372 - countNow;
  const pads = [];
  for (let i = 0; i < need; i += 1) {
    pads.push(`('pad_rehearse_${String(i).padStart(6, '0')}')`);
  }
  psqlLocal(
    DB,
    `insert into supabase_migrations.schema_migrations(version) values ${pads.join(',\n')} on conflict do nothing;`,
  );
}

const props = psqlAt(DB, 'select count(*) from public.properties where archived_at is null');
const migs = psqlAt(DB, 'select count(*) from supabase_migrations.schema_migrations');
const has550 = psqlAt(
  DB,
  `select exists(select 1 from supabase_migrations.schema_migrations where version='20261130355000')`,
);
const hasQty = psqlAt(
  DB,
  `select exists(select 1 from information_schema.columns where table_schema='public' and table_name='tariff_versions' and column_name='quantity_basis')`,
);
console.log(JSON.stringify({ before: { migs, props, has550, hasQty } }));
if (migs !== '372' || props !== '115' || has550 !== 'f' || hasQty !== 'f') {
  throw new Error('precondition failed for 372/115 clean upgrade base');
}

// Build package dir with READY apply script + real migrations + checks.
fs.rmSync(PKG, { recursive: true, force: true });
fs.mkdirSync(path.join(PKG, 'migrations'), { recursive: true });
fs.mkdirSync(path.join(PKG, 'scripts'), { recursive: true });
fs.mkdirSync(path.join(PKG, 'sql'), { recursive: true });

for (const name of MIGS) {
  writeLf(path.join(PKG, 'migrations', name), fs.readFileSync(path.join(root, 'supabase', 'migrations', name), 'utf8'));
}
writeLf(
  path.join(PKG, 'scripts', 'wrap-migration-atomic.mjs'),
  fs.readFileSync(path.join(root, 'scripts', 'release', 'wrap-migration-atomic.mjs'), 'utf8'),
);
writeLf(
  path.join(PKG, 'scripts', 'check-migrations-utf8.mjs'),
  `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migDir = path.join(root, 'migrations');
let bad = 0;
for (const f of fs.readdirSync(migDir)) {
  if (!f.endsWith('.sql')) continue;
  const buf = fs.readFileSync(path.join(migDir, f));
  if (buf.includes(0xff) || buf.includes(0xfe)) bad += 1;
}
if (bad) { console.error('UTF8_FAIL', bad); process.exit(1); }
console.log(JSON.stringify({ ok: true, gate: 'migrations-utf8', badCount: 0 }));
`,
);

const versions = MIGS.map((f) => f.slice(0, 14));
const applySh = renderSafeApplyScript({
  templatePath: path.join(root, 'scripts', 'release', 'apply-migrations-safe.sh.template'),
  expectedRef: 'qxtvybxcctqplhxjtyhh',
  countBefore: 372,
  countAfter: 376,
  props: 115,
  baseVersion: '20261130354900',
  migFiles: MIGS,
});
if (
  applySh.includes('__MIG_LINES__') ||
  !applySh.includes('REFUSAL_STDIN_MAPPED_TO_PKG_DASH') ||
  !applySh.includes('mapped+=("-")') ||
  !applySh.includes('docker_args+=(-i)')
) {
  throw new Error('apply script render missing stdin/docker -i guards');
}
writeLf(path.join(PKG, 'scripts', 'apply_migrations_safe.sh'), applySh);

const precheck = `-- harness precheck
select count(*)::bigint as migration_count from supabase_migrations.schema_migrations;
${readPrecheckAssertions(root)}
`;
const postcheck = buildUpgradePostcheckSql({
  versions,
  countAfter: 376,
  props: 115,
  assertionsSql: readPostcheckAssertions(root),
});
writeLf(path.join(PKG, 'sql', 'upgrade_precheck.sql'), precheck);
writeLf(path.join(PKG, 'sql', 'upgrade_postcheck.sql'), postcheck);

const pkgDocker = PKG.replace(/\\/g, '/');
const runApply = (extraEnv = {}) => {
  const r = spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '-i',
      '--add-host=host.docker.internal:host-gateway',
      '-v',
      '//var/run/docker.sock:/var/run/docker.sock',
      '-v',
      `${pkgDocker}:/pkg`,
      '-e',
      'DOM_CONTROL_UPGRADE_HARNESS=1',
      '-e',
      'PGHOST=host.docker.internal',
      '-e',
      'PGPORT=55022',
      '-e',
      'PGUSER=postgres',
      '-e',
      `PGDATABASE=${DB}`,
      '-e',
      'PGPASSWORD=postgres',
      '-e',
      'PGSSLMODE=disable',
      '-e',
      `DOM_CONTROL_PKG_HOST_PATH=${pkgDocker}`,
      ...Object.entries(extraEnv).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
      'node:22-bookworm',
      'bash',
      '-lc',
      [
        'set -euo pipefail',
        'export DEBIAN_FRONTEND=noninteractive',
        'apt-get update -qq',
        'apt-get install -y -qq postgresql-client util-linux docker.io >/dev/null',
        'echo "HOST_PSQL=$(psql --version)"',
        'echo "DOCKER_PKG_MOUNT=${DOM_CONTROL_PKG_HOST_PATH}"',
        'maj=$(psql --version | sed -n "s/.* \\([0-9][0-9]*\\)\\..*/\\1/p")',
        'test -n "$maj"',
        'if [ "$maj" -ge 17 ]; then echo "REFUSAL_HOST_PSQL_TOO_NEW maj=$maj"; exit 2; fi',
        'chmod +x /pkg/scripts/apply_migrations_safe.sh',
        'bash /pkg/scripts/apply_migrations_safe.sh',
      ].join('\n'),
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  return r;
};

console.log('PHASE_FULL_APPLY psql16→docker17');
const full = runApply();
process.stdout.write(full.stdout || '');
process.stderr.write(full.stderr || '');
if (full.status !== 0) {
  throw new Error(`full apply failed status=${full.status}`);
}

const after = {
  migs: psqlAt(DB, 'select count(*) from supabase_migrations.schema_migrations'),
  props: psqlAt(DB, 'select count(*) from public.properties where archived_at is null'),
  has553: psqlAt(
    DB,
    `select exists(select 1 from supabase_migrations.schema_migrations where version='20261130355300')`,
  ),
  qty: psqlAt(
    DB,
    `select exists(select 1 from information_schema.columns where table_schema='public' and table_name='tariff_versions' and column_name='quantity_basis')`,
  ),
  logo: psqlAt(
    DB,
    `select exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='is_active_complex_logo_path')`,
  ),
};
console.log(JSON.stringify({ after }));
if (after.migs !== '376' || after.props !== '115' || after.has553 !== 't' || after.qty !== 't' || after.logo !== 't') {
  throw new Error('post-apply invariants failed');
}

// Reset DB again for fail-midway + resume + parallel flock tests (lightweight fake mids).
console.log('PHASE_FAIL_MIDWAY_AND_RESUME');
sh([
  'docker',
  'exec',
  '-i',
  DB_CONTAINER,
  'psql',
  '-U',
  'postgres',
  '-d',
  'postgres',
  '-c',
  `select pg_terminate_backend(pid) from pg_stat_activity where datname='${DB}' and pid <> pg_backend_pid();`,
]);
sh(['docker', 'exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-c', `drop database if exists ${DB};`]);
sh([
  'docker',
  'exec',
  '-i',
  DB_CONTAINER,
  'psql',
  '-U',
  'postgres',
  '-d',
  'postgres',
  '-c',
  `create database ${DB};`,
]);
psqlLocal(
  DB,
  `
create schema supabase_migrations;
create table supabase_migrations.schema_migrations(version text primary key);
create table public.properties(id int primary key, archived_at timestamptz);
create table public.staff(id int);
insert into public.properties(id)
select g from generate_series(1,115) g;
insert into supabase_migrations.schema_migrations(version)
select '20261130354900'
union all
select 'pad_' || lpad(g::text, 5, '0') from generate_series(1,371) g;
grant select on public.staff to authenticated;
`,
);
// Minimal package with 3 toy migrations; second fails.
const toyPkg = path.join(root, 'tmp', 'rehearsal_apply_fail_pkg');
fs.rmSync(toyPkg, { recursive: true, force: true });
fs.mkdirSync(path.join(toyPkg, 'migrations'), { recursive: true });
fs.mkdirSync(path.join(toyPkg, 'scripts'), { recursive: true });
fs.mkdirSync(path.join(toyPkg, 'sql'), { recursive: true });
writeLf(
  path.join(toyPkg, 'migrations', '20261130355000_a.sql'),
  `begin;\ncreate table public.t_a(id int primary key);\ninsert into public.t_a values (1);\ncommit;\n`,
);
writeLf(
  path.join(toyPkg, 'migrations', '20261130355100_b_fail.sql'),
  `begin;\ncreate table public.t_b(id int primary key);\ninsert into public.t_b values (1);\nselect 1/0;\ncommit;\n`,
);
writeLf(
  path.join(toyPkg, 'migrations', '20261130355200_c.sql'),
  `begin;\ncreate table public.t_c(id int primary key);\ncommit;\n`,
);
writeLf(
  path.join(toyPkg, 'migrations', '20261130355300_d.sql'),
  `begin;\ncreate table public.t_d(id int primary key);\ncommit;\n`,
);
writeLf(
  path.join(toyPkg, 'scripts', 'wrap-migration-atomic.mjs'),
  fs.readFileSync(path.join(root, 'scripts', 'release', 'wrap-migration-atomic.mjs'), 'utf8'),
);
writeLf(
  path.join(toyPkg, 'sql', 'upgrade_precheck.sql'),
  `do $$ begin
  if (select count(*) from supabase_migrations.schema_migrations) < 372
     or (select count(*) from supabase_migrations.schema_migrations) > 376 then
    raise exception 'PRECHECK_FAIL';
  end if;
  if (select count(*) from public.properties where archived_at is null) <> 115 then raise exception 'PRECHECK_FAIL props'; end if;
  raise notice 'PRECHECK_OK';
end $$;`,
);
writeLf(
  path.join(toyPkg, 'sql', 'upgrade_postcheck.sql'),
  `do $$ begin
  if (select count(*) from supabase_migrations.schema_migrations) <> 376 then raise exception 'POSTCHECK_FAIL'; end if;
  raise notice 'POSTCHECK_OK';
end $$;`,
);
const toyApply = renderSafeApplyScript({
  templatePath: path.join(root, 'scripts', 'release', 'apply-migrations-safe.sh.template'),
  expectedRef: 'qxtvybxcctqplhxjtyhh',
  countBefore: 372,
  countAfter: 376,
  props: 115,
  baseVersion: '20261130354900',
  migFiles: [
    '20261130355000_a.sql',
    '20261130355100_b_fail.sql',
    '20261130355200_c.sql',
    '20261130355300_d.sql',
  ],
});
writeLf(path.join(toyPkg, 'scripts', 'apply_migrations_safe.sh'), toyApply);
writeLf(
  path.join(toyPkg, 'scripts', 'check-migrations-utf8.mjs'),
  `#!/usr/bin/env node\nconsole.log(JSON.stringify({ok:true,badCount:0}));\n`,
);

const runToy = (pkgPath) => {
  const pkgD = pkgPath.replace(/\\/g, '/');
  return spawnSync(
    'docker',
    [
      'run',
      '--rm',
      '-i',
      '--add-host=host.docker.internal:host-gateway',
      '-v',
      '//var/run/docker.sock:/var/run/docker.sock',
      '-v',
      `${pkgD}:/pkg`,
      '-e',
      'DOM_CONTROL_UPGRADE_HARNESS=1',
      '-e',
      'PGHOST=host.docker.internal',
      '-e',
      'PGPORT=55022',
      '-e',
      'PGUSER=postgres',
      '-e',
      `PGDATABASE=${DB}`,
      '-e',
      'PGPASSWORD=postgres',
      '-e',
      'PGSSLMODE=disable',
      '-e',
      `DOM_CONTROL_PKG_HOST_PATH=${pkgD}`,
      'node:22-bookworm',
      'bash',
      '-lc',
      [
        'set -euo pipefail',
        'export DEBIAN_FRONTEND=noninteractive',
        'apt-get update -qq',
        'apt-get install -y -qq postgresql-client util-linux docker.io >/dev/null',
        'maj=$(psql --version | sed -n "s/.* \\([0-9][0-9]*\\)\\..*/\\1/p")',
        'test "$maj" -lt 17',
        'chmod +x /pkg/scripts/apply_migrations_safe.sh',
        'bash /pkg/scripts/apply_migrations_safe.sh',
      ].join('\n'),
    ],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  );
};

const failRun = runToy(toyPkg);
process.stdout.write(failRun.stdout || '');
process.stderr.write(failRun.stderr || '');
if (failRun.status === 0) throw new Error('expected mid-apply failure');
if (!String(failRun.stdout + failRun.stderr).includes('STOPPED_AT=20261130355100')) {
  throw new Error('expected STOPPED_AT=20261130355100');
}
if (psqlAt(DB, `select exists(select 1 from supabase_migrations.schema_migrations where version='20261130355000')`) !== 't') {
  throw new Error('55000 should be recorded after success');
}
if (psqlAt(DB, `select exists(select 1 from supabase_migrations.schema_migrations where version='20261130355100')`) !== 'f') {
  throw new Error('55100 must not be falsely recorded');
}
if (psqlAt(DB, `select to_regclass('public.t_b') is not null`) !== 'f') {
  throw new Error('failed migration leaked t_b');
}
if (psqlAt(DB, `select to_regclass('public.t_a') is not null`) !== 't') {
  throw new Error('successful 55000 object missing');
}

// Fix mid migration and resume.
writeLf(
  path.join(toyPkg, 'migrations', '20261130355100_b_fail.sql'),
  `begin;\ncreate table public.t_b(id int primary key);\ninsert into public.t_b values (1);\ncommit;\n`,
);
const resume = runToy(toyPkg);
process.stdout.write(resume.stdout || '');
process.stderr.write(resume.stderr || '');
if (resume.status !== 0) throw new Error('resume apply failed');
if (!String(resume.stdout).includes('SKIP_ALREADY_APPLIED 20261130355000')) {
  throw new Error('resume did not skip 55000');
}
if (psqlAt(DB, 'select count(*) from supabase_migrations.schema_migrations') !== '376') {
  throw new Error('resume did not reach 376');
}

console.log('PHASE_PARALLEL_FLOCK');
const lockDir = path.join(root, 'tmp', 'rehearsal_apply_lockdir');
fs.rmSync(lockDir, { recursive: true, force: true });
fs.mkdirSync(lockDir, { recursive: true });
const lockDirDocker = lockDir.replace(/\\/g, '/');
sh(['docker', 'rm', '-f', 'dom-apply-flock-holder'], { stdio: 'ignore' });
const locked = spawnSync(
  'docker',
  [
    'run',
    '--rm',
    '-d',
    '--name',
    'dom-apply-flock-holder',
    '-v',
    `${lockDirDocker}:/locks`,
    'node:22-bookworm',
    'bash',
    '-lc',
    [
      'apt-get update -qq && apt-get install -y -qq util-linux >/dev/null',
      'exec 9>/locks/dom-control-apply-qxtvybxcctqplhxjtyhh.lock',
      'flock -n 9',
      'echo LOCKED > /locks/holder_ready',
      'sleep 60',
    ].join('\n'),
  ],
  { encoding: 'utf8' },
);
if (locked.status !== 0) throw new Error(`failed to start flock holder: ${locked.stderr}`);
for (let i = 0; i < 60; i += 1) {
  if (fs.existsSync(path.join(lockDir, 'holder_ready'))) break;
  execFileSync('docker', ['run', '--rm', 'busybox', 'sleep', '1'], { encoding: 'utf8' });
}
if (!fs.existsSync(path.join(lockDir, 'holder_ready'))) {
  sh(['docker', 'rm', '-f', 'dom-apply-flock-holder'], { stdio: 'ignore' });
  throw new Error('flock holder did not become ready');
}
const blocked = spawnSync(
  'docker',
  [
    'run',
    '--rm',
    '-i',
    '--add-host=host.docker.internal:host-gateway',
    '-v',
    '//var/run/docker.sock:/var/run/docker.sock',
    '-v',
    `${toyPkg.replace(/\\/g, '/')}:/pkg`,
    '-v',
    `${lockDirDocker}:/locks`,
    '-e',
    'DOM_CONTROL_UPGRADE_HARNESS=1',
    '-e',
    `DOM_CONTROL_PKG_HOST_PATH=${toyPkg.replace(/\\/g, '/')}`,
    '-e',
    'TMPDIR=/locks',
    '-e',
    'PGHOST=host.docker.internal',
    '-e',
    'PGPORT=55022',
    '-e',
    'PGUSER=postgres',
    '-e',
    `PGDATABASE=${DB}`,
    '-e',
    'PGPASSWORD=postgres',
    '-e',
    'PGSSLMODE=disable',
    'node:22-bookworm',
    'bash',
    '-lc',
    [
      'set -euo pipefail',
      'export DEBIAN_FRONTEND=noninteractive',
      'apt-get update -qq',
      'apt-get install -y -qq postgresql-client util-linux docker.io >/dev/null',
      'maj=$(psql --version | sed -n "s/.* \\([0-9][0-9]*\\)\\..*/\\1/p")',
      'test "$maj" -lt 17',
      'chmod +x /pkg/scripts/apply_migrations_safe.sh',
      'bash /pkg/scripts/apply_migrations_safe.sh',
    ].join('\n'),
  ],
  { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
);
sh(['docker', 'rm', '-f', 'dom-apply-flock-holder'], { stdio: 'ignore' });
process.stdout.write(blocked.stdout || '');
process.stderr.write(blocked.stderr || '');
if (blocked.status === 0) throw new Error('parallel apply should fail while flock held');
if (!String(blocked.stdout + blocked.stderr).includes('STOPPED_AT=parallel_apply_flock')) {
  throw new Error('expected STOPPED_AT=parallel_apply_flock');
}

console.log(
  JSON.stringify({
    ok: true,
    rehearsal: 'ready-apply-script host-psql16→docker-postgres17',
    fullUpgrade: '372→376',
    failMidway: 'rolled back + no false registry + resume OK',
    parallelFlock: 'blocked',
  }, null, 2),
);

// cleanup
sh([
  'docker',
  'exec',
  '-i',
  DB_CONTAINER,
  'psql',
  '-U',
  'postgres',
  '-d',
  'postgres',
  '-c',
  `select pg_terminate_backend(pid) from pg_stat_activity where datname='${DB}' and pid <> pg_backend_pid();`,
]);
sh(['docker', 'exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-c', `drop database if exists ${DB};`]);
