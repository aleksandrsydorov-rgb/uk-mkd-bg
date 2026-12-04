/**
 * Shared builders for Amadeus 11 existing-complex upgrade packages.
 */
import fs from 'node:fs';
import path from 'node:path';

export function buildDepositAndElectricityPostcheckSelects() {
  return `-- Deposit + electricity invariants (select form for human review)
select exists(
  select 1 from information_schema.columns
  where table_schema='public' and table_name='electricity_meters' and column_name='billing_subject'
) as has_meter_billing_subject;

select exists(
  select 1 from information_schema.tables
  where table_schema='public' and table_name='electricity_legal_month_rates'
) as has_legal_month_rates;

select exists(
  select 1 from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'admin_correct_electricity_legal_month_rate'
) as has_correct_legal_month_rate;

select exists(
  select 1 from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'electricity_billing_path'
) as has_electricity_billing_path;

select exists(
  select 1 from information_schema.tables
  where table_schema='public' and table_name='owner_deposit_accounts'
) as has_owner_deposit_accounts;

select exists(
  select 1 from information_schema.tables
  where table_schema='public' and table_name='owner_deposit_ledger'
) as has_owner_deposit_ledger;

select exists(
  select 1 from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname='public' and c.relname='owner_deposit_accounts' and c.relrowsecurity
) as owner_deposit_accounts_rls;

select exists(
  select 1 from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname='public' and c.relname='owner_deposit_ledger' and c.relrowsecurity
) as owner_deposit_ledger_rls;

select exists(
  select 1 from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'get_owner_deposit_balance'
) as has_get_owner_deposit_balance;

select exists(
  select 1 from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'admin_owner_deposit_top_up'
) as has_admin_owner_deposit_top_up;

select exists(
  select 1 from information_schema.columns
  where table_schema='public' and table_name='tariff_versions' and column_name='quantity_basis'
) as has_tariff_quantity_basis;

select exists(
  select 1 from information_schema.columns
  where table_schema='public' and table_name='support_fee_assessments' and column_name='quantity_basis_snapshot'
) as has_sf_quantity_basis_snapshot;

select exists(
  select 1 from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'support_fee_quantity_sqm'
) as has_support_fee_quantity_sqm;

select exists(
  select 1 from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'is_active_complex_logo_path'
) as has_is_active_complex_logo_path;
`;
}

export function readPostcheckAssertions(repoRoot) {
  return fs.readFileSync(
    path.join(repoRoot, 'scripts', 'release', 'upgrade-postcheck-assertions.sql'),
    'utf8',
  );
}

export function readPrecheckAssertions(repoRoot) {
  return fs.readFileSync(
    path.join(repoRoot, 'scripts', 'release', 'upgrade-precheck-assertions.sql'),
    'utf8',
  );
}

export function buildUpgradePostcheckSql({
  versions,
  countAfter,
  props,
  assertionsSql,
}) {
  return `-- Postcheck after upgrade. Select probes + hard assertions.
-- Expect: migration_count=${countAfter}, properties_active=${props}.

select count(*)::bigint as migration_count from supabase_migrations.schema_migrations;

select version
from supabase_migrations.schema_migrations
where version in (
${versions.map((v) => `  '${v}'`).join(',\n')}
)
order by 1;

select count(*)::bigint as properties_active
from public.properties
where archived_at is null;

select has_table_privilege('authenticated', 'public.staff', 'select') as auth_can_select_staff;

${buildDepositAndElectricityPostcheckSelects()}

-- Hard assertions (RAISE on failure)
${assertionsSql}
`;
}

export function renderSafeApplyScript({
  templatePath,
  expectedRef,
  countBefore,
  countAfter,
  props,
  baseVersion,
  migFiles,
}) {
  const template = fs.readFileSync(templatePath, 'utf8');
  const migLines = migFiles
    .map((name) => {
      const ver = name.slice(0, 14);
      return `  '${ver}:${name}'`;
    })
    .join('\n');
  const rendered = template
    .replaceAll('__EXPECTED_REF__', expectedRef)
    .replaceAll('__EXPECTED_COUNT_BEFORE__', String(countBefore))
    .replaceAll('__EXPECTED_COUNT_AFTER__', String(countAfter))
    .replaceAll('__EXPECTED_PROPS__', String(props))
    .replaceAll('__BASE_VERSION__', baseVersion)
    .replaceAll('__MIG_LINES__', migLines);
  if (rendered.includes('__MIG_LINES__') || rendered.includes('__EXPECTED_')) {
    throw new Error('apply script still contains unsubstituted packer placeholders');
  }
  if (!migFiles.every((name) => rendered.includes(name))) {
    throw new Error('apply script missing one or more migration file names');
  }
  return rendered;
}

export function assertNoOwnerDepositWallets(sqlText) {
  if (/owner_deposit_wallets/i.test(sqlText)) {
    throw new Error('postcheck must not reference owner_deposit_wallets');
  }
}

export function writePackageUtf8Gate(pkgDir) {
  const destDir = path.join(pkgDir, 'scripts');
  fs.mkdirSync(destDir, { recursive: true });
  const body = `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'migrations');
const REPL = String.fromCharCode(0xfffd);

function validateUtf8Buffer(buf) {
  let i = 0;
  while (i < buf.length) {
    const c = buf[i];
    if (c <= 0x7f) { i += 1; continue; }
    if ((c & 0xe0) === 0xc0) {
      if (i + 1 >= buf.length || (buf[i + 1] & 0xc0) !== 0x80 || c < 0xc2) return { ok: false, at: i };
      i += 2; continue;
    }
    if ((c & 0xf0) === 0xe0) {
      if (i + 2 >= buf.length || (buf[i + 1] & 0xc0) !== 0x80 || (buf[i + 2] & 0xc0) !== 0x80) return { ok: false, at: i };
      i += 3; continue;
    }
    if ((c & 0xf8) === 0xf0) {
      if (i + 3 >= buf.length || (buf[i + 1] & 0xc0) !== 0x80 || (buf[i + 2] & 0xc0) !== 0x80 || (buf[i + 3] & 0xc0) !== 0x80) return { ok: false, at: i };
      i += 4; continue;
    }
    return { ok: false, at: i };
  }
  if (buf.toString('utf8').includes(REPL)) return { ok: false, at: -1 };
  return { ok: true };
}

const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const bad = [];
for (const f of files) {
  const buf = fs.readFileSync(path.join(dir, f));
  const r = validateUtf8Buffer(buf);
  if (!r.ok) bad.push(f);
}
if (bad.length) {
  console.error(JSON.stringify({ ok: false, gate: 'package-migrations-utf8', bad }, null, 2));
  process.exit(1);
}
console.log(JSON.stringify({ ok: true, gate: 'package-migrations-utf8', filesScanned: files.length }));
`;
  fs.writeFileSync(path.join(destDir, 'check-migrations-utf8.mjs'), body, 'utf8');
}
