/**
 * Build Amadeus 11 existing-complex upgrade ZIP from pack-*.env + docker tar.
 * Usage: node scripts/release/build-amadeus11-upgrade-pack.mjs tmp/pack-<name>.env
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  assertNoOwnerDepositWallets,
  buildUpgradePostcheckSql,
  readPostcheckAssertions,
  renderSafeApplyScript,
  writePackageUtf8Gate,
} from './upgradePackLib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const envPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, 'tmp', 'pack-engineer-internet-554-561.env');

execFileSync(process.execPath, [path.join(root, 'scripts', 'check-migrations-utf8.mjs')], {
  stdio: 'inherit',
});

const env = Object.fromEntries(
  fs
    .readFileSync(envPath, 'utf8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf('=');
      return [line.slice(0, i), line.slice(i + 1)];
    }),
);

const pkgDir = env.PKG_DIR;
const zipPath = env.ZIP_PATH;
const tarName = env.TAR_NAME;
const sha = env.SHA;
const short12 = env.SHORT12;
const tag = env.TAG;
const imageId = env.IMAGE_ID;
const prevTag = env.PREV_TAG;
const prevId = env.PREV_ID;
const pkgName = env.PKG_NAME;
const vpsPkg = env.VPS_PKG;
const zipShaExpected = env.ZIP_SHA256_EXPECTED || '';

const MIGS = String(env.MIG_FILES || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
if (MIGS.length === 0) {
  throw new Error('pack env MIG_FILES is required (comma-separated migration filenames)');
}
const versions = MIGS.map((f) => f.slice(0, 14));
const countBefore = Number(env.COUNT_BEFORE || 0);
const countAfter = Number(env.COUNT_AFTER || 0);
const baseVersion = String(env.BASE_VERSION || '').trim();
const propsExpected = Number(env.PROPS || 115);
const compositionMd = String(env.COMPOSITION_MD || '').replace(/\\n/g, '\n');
/** Versions that must already be recorded before this pack applies (resume prefix). */
const requiredPresent = String(env.REQUIRED_PRESENT_VERSIONS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
/** Extra schema_migrations versions to assert in postcheck beyond MIG_FILES (e.g. already-applied prefix). */
const postcheckExtraVersions = String(env.POSTCHECK_EXTRA_VERSIONS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const postcheckVersions = [...new Set([...postcheckExtraVersions, ...versions])].sort();
if (!Number.isFinite(countBefore) || !Number.isFinite(countAfter) || !baseVersion) {
  throw new Error('pack env COUNT_BEFORE, COUNT_AFTER, BASE_VERSION are required');
}
if (countAfter !== countBefore + MIGS.length) {
  throw new Error(
    `COUNT_AFTER (${countAfter}) must equal COUNT_BEFORE (${countBefore}) + MIGS (${MIGS.length})`,
  );
}

function writeLf(rel, content) {
  const abs = path.join(pkgDir, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const body = String(content).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  fs.writeFileSync(abs, body.endsWith('\n') ? body : `${body}\n`, 'utf8');
  if (fs.readFileSync(abs).includes(0x0d)) throw new Error(`CRLF detected in ${rel}`);
}

function copyTextLf(srcAbs, rel) {
  if (!fs.existsSync(srcAbs)) throw new Error(`missing text source for ${rel}: ${srcAbs}`);
  writeLf(rel, fs.readFileSync(srcAbs, 'utf8'));
}

fs.rmSync(pkgDir, { recursive: true, force: true });
fs.mkdirSync(pkgDir, { recursive: true });

const tarSrc = path.join(root, 'tmp', tarName);
if (!fs.existsSync(tarSrc)) throw new Error(`missing docker tar: ${tarSrc}`);
fs.copyFileSync(tarSrc, path.join(pkgDir, tarName));
copyTextLf(
  path.join(root, 'distribution', 'universal-fresh', 'compose.universal.yaml'),
  'compose.universal.yaml',
);

for (const name of MIGS) {
  const src = path.join(root, 'supabase', 'migrations', name);
  if (!fs.existsSync(src)) throw new Error(`missing migration ${name}`);
  copyTextLf(src, `migrations/${name}`);
}

const imageMeta = `PRODUCT=DOM CONTROL V1.0.0
GIT_SHA=${sha}
IMAGE_TAG=${tag}
IMAGE_ID=${imageId}
PLATFORM=linux/amd64
MIGRATIONS=${versions.join(',')}
EXPECTED_MIGRATION_COUNT_BEFORE=${countBefore}
EXPECTED_MIGRATION_COUNT_AFTER=${countAfter}
EXPECTED_PROPERTIES_ACTIVE=${propsExpected}
TARGET_PROJECT_REF=qxtvybxcctqplhxjtyhh
TARGET_SITE=https://check.amadeus11.online
COMPOSE_PROJECT=dom-control-amadeus11
LIVE_RELEASE_DIR=/opt/dom-control/releases/dom_control_v1.0.0
APP_ENV_FILE=/etc/dom-control/amadeus11-env
DB_INSTALL_ENV=/etc/dom-control/amadeus11-db-install.env
PREVIOUS_IMAGE_TAG=${prevTag}
PREVIOUS_IMAGE_ID=${prevId}
PACKAGE_KIND=existing-complex-upgrade-with-migrations
FORBIDDEN=fresh_install,apply_fresh_db.sh,data wipe,secret/Caddy/domain/port changes,universal release,production PASS from local
`;

const hasLines = versions
  .map(
    (v) =>
      `select exists(select 1 from supabase_migrations.schema_migrations where version = '${v}') as has_${v.slice(-5)};`,
  )
  .join('\n');

const packageVersionListSql = versions.map((v) => `    '${v}'`).join(',\n');
const firstVer = versions[0];
const lastVer = versions[versions.length - 1];

const precheckAssertions = `-- Pack-generated Amadeus 11 upgrade precheck assertions (blocking).
-- Fresh start: migration_count=${countBefore} and package versions absent.
-- Resume: migration_count in [${countBefore}..${countAfter}] with a contiguous applied prefix.

do $assert$
declare
  v_migs bigint;
  v_props bigint;
  v_present text;
  v_pkg text[] := array[
${packageVersionListSql}
  ];
  v_i integer;
  v_seen_gap boolean := false;
  v_has boolean;
begin
  select count(*)::bigint into v_migs from supabase_migrations.schema_migrations;
  if v_migs < ${countBefore} or v_migs > ${countAfter} then
    raise exception 'PRECHECK_FAIL migration_count=% allowed=${countBefore}..${countAfter}', v_migs;
  end if;

  select count(*)::bigint into v_props
  from public.properties
  where archived_at is null;
  if v_props <> ${propsExpected} then
    raise exception 'PRECHECK_FAIL properties_active=% expected=${propsExpected}', v_props;
  end if;

  if not exists (
    select 1 from supabase_migrations.schema_migrations where version = '${baseVersion}'
  ) then
    raise exception 'PRECHECK_FAIL missing base version ${baseVersion}';
  end if;

${
  requiredPresent.length
    ? `  -- Required already-applied prefix (resume from partial upgrade).
  if exists (
    select 1
    from (
      values
${requiredPresent.map((v) => `        ('${v}')`).join(',\n')}
    ) as required(version)
    where not exists (
      select 1 from supabase_migrations.schema_migrations sm where sm.version = required.version
    )
  ) then
    raise exception 'PRECHECK_FAIL missing required already-applied versions (expected 56500-57000 present)';
  end if;
`
    : ''
}
  -- Package versions must form a prefix (no holes) so resume cannot skip a failed mid version.
  for v_i in 1 .. array_length(v_pkg, 1) loop
    select exists(
      select 1 from supabase_migrations.schema_migrations where version = v_pkg[v_i]
    ) into v_has;
    if v_has then
      if v_seen_gap then
        raise exception 'PRECHECK_FAIL package version hole before %', v_pkg[v_i];
      end if;
    else
      v_seen_gap := true;
    end if;
  end loop;

  if v_migs = ${countBefore} then
    select string_agg(version, ', ' order by version) into v_present
    from supabase_migrations.schema_migrations
    where version = any (v_pkg);
    if v_present is not null then
      raise exception 'PRECHECK_FAIL package versions already present at baseline: %', v_present;
    end if;
  end if;

  if not has_table_privilege('authenticated', 'public.staff', 'select') then
    raise exception 'PRECHECK_FAIL authenticated cannot SELECT public.staff';
  end if;

  raise notice 'PRECHECK_OK migration_count=% properties_active=%', v_migs, v_props;
end
$assert$;
`;

const postcheckAssertions = readPostcheckAssertions(root)
  .replace(/migration_count=376/g, `migration_count=${countAfter}`)
  .replace(/v_migs <> 376/g, `v_migs <> ${countAfter}`)
  .replace(/expected=376/g, `expected=${countAfter}`)
  .replace(
    /raise notice 'POSTCHECK_OK migration_count=% properties_active=%', v_migs, v_props;/g,
    `select string_agg(version, ', ' order by version) into v_missing
  from (
    values
${postcheckVersions.map((v) => `      ('${v}')`).join(',\n')}
  ) as required(version)
  where not exists (
    select 1 from supabase_migrations.schema_migrations sm where sm.version = required.version
  );
  if v_missing is not null then
    raise exception 'POSTCHECK_FAIL missing package versions: %', v_missing;
  end if;

  -- Regression: objects from earlier Amadeus 11 packs already on production base.
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='internet_subscriptions'
      and column_name='billing_paused_on'
  ) then
    raise exception 'POSTCHECK_FAIL missing internet_subscriptions.billing_paused_on';
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname='public' and p.proname='admin_request_internet_disable'
  ) then
    raise exception 'POSTCHECK_FAIL missing admin_request_internet_disable';
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname='public' and p.proname='admin_request_internet_enable'
  ) then
    raise exception 'POSTCHECK_FAIL missing admin_request_internet_enable';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='uk_expenses'
      and column_name='resubmitted_at'
  ) then
    raise exception 'POSTCHECK_FAIL missing uk_expenses.resubmitted_at';
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname='public' and p.proname='is_field_expense_staff'
  ) then
    raise exception 'POSTCHECK_FAIL missing is_field_expense_staff';
  end if;

  -- New objects from package migrations 56500..58000.
  select string_agg(fn, ', ' order by fn) into v_missing
  from (
    values
      ('public_portal_operator_facts'),
      ('admin_reject_owner_book_card_change'),
      ('admin_complete_security_request'),
      ('admin_delete_budget_line'),
      ('admin_create_budget_category_line'),
      ('admin_rename_budget_category'),
      ('budget_year_closing_result_eur'),
      ('owner_mark_announcement_read'),
      ('admin_set_announcement_archived'),
      ('first_run_assert_legal_documents_ready'),
      ('portal_legal_admin_delete_draft'),
      ('portal_legal_admin_publish')
  ) as required(fn)
  where not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname='public' and p.proname = required.fn
  );
  if v_missing is not null then
    raise exception 'POSTCHECK_FAIL missing package RPCs: %', v_missing;
  end if;

  if not exists (
    select 1 from public.first_run_stage_catalog where stage_key = 'legal_documents'
  ) then
    raise exception 'POSTCHECK_FAIL missing first_run_stage_catalog.legal_documents';
  end if;
${
  versions.includes('20261130358100')
    ? `
  -- Budget 58100: no historical line deletes; provenance column does not exist.
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'budget_lines' and column_name = 'source'
  ) then
    raise exception 'POSTCHECK_FAIL unexpected budget_lines.source (migration contract changed)';
  end if;

  if not exists (
    select 1 from public.budget_categories where code = 'client_expense' and active is true
  ) then
    raise exception 'POSTCHECK_FAIL client_expense must remain active';
  end if;

  if not exists (
    select 1 from public.budget_categories where code = 'complex_unassigned' and active is true
  ) then
    raise exception 'POSTCHECK_FAIL complex_unassigned must remain active';
  end if;

  -- admin_create_budget_year must not auto-seed catalog zero lines (probe via pg_get_functiondef).
  if position(
    'from public.budget_categories as c where c.active is true'
    in pg_get_functiondef('public.admin_create_budget_year(integer, text)'::regprocedure)
  ) > 0 then
    raise exception 'POSTCHECK_FAIL admin_create_budget_year still seeds active categories';
  end if;

  if position(
    'complex_unassigned'
    in pg_get_functiondef('public.admin_budget_execution(uuid)'::regprocedure)
  ) = 0 then
    raise exception 'POSTCHECK_FAIL admin_budget_execution must exclude complex_unassigned from plan';
  end if;

  if (
    select count(*) from public.budget_categories
    where code in ('maintenance','cleaning','security','client_expense','complex_unassigned')
  ) < 5 then
    raise exception 'POSTCHECK_FAIL budget seed/placeholder categories missing';
  end if;
`
    : ''
}
${
  versions.includes('20261130358500')
    ? `
  -- Building documents 58300..58500: workplace-ready, staff select, publish/archive RPCs.
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'building_module_workplace_ready'
  ) then
    raise exception 'POSTCHECK_FAIL missing building_module_workplace_ready';
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'publish_building_document'
  ) then
    raise exception 'POSTCHECK_FAIL missing publish_building_document';
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'archive_building_document'
  ) then
    raise exception 'POSTCHECK_FAIL missing archive_building_document';
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'can_read_building_document'
  ) then
    raise exception 'POSTCHECK_FAIL missing can_read_building_document';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'building_documents'
      and policyname = 'building_documents_select'
  ) then
    raise exception 'POSTCHECK_FAIL missing building_documents_select policy';
  end if;
`
    : ''
}
  raise notice 'POSTCHECK_OK migration_count=% properties_active=%', v_migs, v_props;`,
  );

const precheck = `-- Precheck before applying ${firstVer}..${lastVer} on existing Amadeus 11 complex.
-- Expect: migration_count=${countBefore}, new versions absent, properties_active=${propsExpected}.

select count(*)::bigint as migration_count from supabase_migrations.schema_migrations;

select exists(
  select 1 from supabase_migrations.schema_migrations where version = '${baseVersion}'
) as has_base;

${hasLines}

select count(*)::bigint as properties_active
from public.properties
where archived_at is null;

select has_table_privilege('authenticated', 'public.staff', 'select') as auth_can_select_staff;

-- Hard assertions (RAISE on failure)
${precheckAssertions}
`;

const postcheck = buildUpgradePostcheckSql({
  versions: postcheckVersions,
  countAfter,
  props: propsExpected,
  assertionsSql: postcheckAssertions,
});
assertNoOwnerDepositWallets(postcheck);
assertNoOwnerDepositWallets(precheck);

const recordSql = `-- Legacy bulk record helper (prefer per-migration RECORD in apply_migrations_safe.sh).
-- Use only for recovery after verified manual applies.
insert into supabase_migrations.schema_migrations(version) values
${versions.map((v) => `  ('${v}')`).join(',\n')}
on conflict do nothing;
`;

const applySh = renderSafeApplyScript({
  templatePath: path.join(root, 'scripts', 'release', 'apply-migrations-safe.sh.template'),
  expectedRef: 'qxtvybxcctqplhxjtyhh',
  countBefore,
  countAfter,
  props: propsExpected,
  baseVersion,
  migFiles: MIGS,
});

const short7 = short12.slice(0, 7);
const zipFileName = `${pkgName}.zip`;
const migRangeHuman = `${firstVer} … ${lastVer} (${MIGS.length} шт.)`;
const compositionBlock =
  compositionMd.trim() ||
  `1. Candidate app image from Git SHA \`${sha}\`.\n2. Migrations ${migRangeHuman}.`;
const upgradeMd = `# DOM CONTROL V1.0.0 — ручное обновление «Амадеус 11» (${short7})

**Только ручной upgrade существующей production-БД.** Не \`apply_fresh_db.sh\`, не fresh install, не wipe.
Не менять Caddy, домен \`check.amadeus11.online\`, host-порт, секреты (кроме \`DOM_CONTROL_APP_IMAGE\`).
Продукт остаётся **DOM CONTROL V1.0.0**. Старые миграции **не** повторять (база \`${baseVersion}\` уже на production). В пакете только ${MIGS.length} новые миграции.

| | |
|---|---|
| Git SHA | \`${sha}\` |
| Candidate tag | \`${tag}\` |
| Candidate Image ID | \`${imageId}\` |
| Previous tag | \`${prevTag}\` |
| Previous Image ID | \`${prevId}\` |
| Platform | \`linux/amd64\` |
| ZIP (локально / VPS) | \`tmp/${zipFileName}\` → \`/opt/dom-control/upgrades/${zipFileName}\` |
| ZIP SHA256 | сверить \`sha256sum\`/\`Get-FileHash\` с значением из финального отчёта релиза (не из чужого пакета) |
| Supabase project ref | \`qxtvybxcctqplhxjtyhh\` |
| Сайт | \`https://check.amadeus11.online\` |
| Новые миграции | \`${migRangeHuman}\` |
| Ожидаемый count до / после | **${countBefore} → ${countAfter}** |
| Апартаменты | **${propsExpected}** |
| Compose project | \`dom-control-amadeus11\` |
| LIVE | \`/opt/dom-control/releases/dom_control_v1.0.0\` |
| App env | \`/etc/dom-control/amadeus11-env\` |
| Каталог пакета на VPS | \`${vpsPkg}\` |

### Состав этого candidate

${compositionBlock}

Это **не** production PASS с локального стенда.

---

## A) Загрузка ZIP с Windows (на машине оператора)

В PowerShell (путь к локальному ZIP подставить свой):

\`\`\`powershell
$Zip = "C:\\Users\\<you>\\Desktop\\uk-mkd-bg-r1-rc8-reconstruct-013610\\tmp\\${zipFileName}"
Get-FileHash -Algorithm SHA256 $Zip
# Сверить digest с SHA256 из отчёта релиза, затем скопировать на VPS, например:
# scp $Zip root@<vps>:/opt/dom-control/upgrades/${zipFileName}
\`\`\`

На VPS после копирования:

\`\`\`bash
set -euo pipefail
ZIP=/opt/dom-control/upgrades/${zipFileName}
sha256sum "$ZIP"
# ожидаемый digest — из отчёта релиза (не из чужого пакета)
\`\`\`

## B) Распаковка через Python (без удаления чужих каталогов)

\`\`\`bash
set -euo pipefail
ZIP=/opt/dom-control/upgrades/${zipFileName}
PKG=${vpsPkg}
test -f "$ZIP"
if test -e "$PKG"; then
  echo "REFUSAL: target exists: $PKG — переименуйте/архивируйте вручную, затем повторите" >&2
  exit 1
fi
mkdir -p "$PKG"
python3 -m zipfile -e "$ZIP" "$PKG"
cd "$PKG"
sha256sum -c SHA256SUMS
test -f IMAGE_META.txt
test -f scripts/apply_migrations_safe.sh
test -f ${tarName}
\`\`\`

---

## Подключение к БД (обязательно до precheck/apply)

\`\`\`bash
set -euo pipefail
cd ${vpsPkg}
DB_INSTALL_ENV=/etc/dom-control/amadeus11-db-install.env
EXPECTED_REF=qxtvybxcctqplhxjtyhh
test -f "$DB_INSTALL_ENV"
set -a; . "$DB_INSTALL_ENV"; set +a
test "\${CONFIRM_PROJECT:?}" = "$EXPECTED_REF"
eval "$(python3 - <<'PY'
import os, urllib.parse, shlex
u = urllib.parse.urlparse(os.environ["DATABASE_URL"])
print(f"export PGHOST={shlex.quote(u.hostname or '')}")
print(f"export PGPORT={shlex.quote(str(u.port or 5432))}")
print(f"export PGUSER={shlex.quote(urllib.parse.unquote(u.username or ''))}")
print(f"export PGDATABASE={shlex.quote(urllib.parse.unquote((u.path or '/postgres').lstrip('/') or 'postgres'))}")
PY
)"
export PGPASSWORD="$DATABASE_PASSWORD"; export PGSSLMODE=require
unset DATABASE_URL DATABASE_PASSWORD
case "$PGHOST" in *.pooler.supabase.com) ;; *) echo REFUSAL_BAD_PGHOST; exit 1 ;; esac
test "$PGUSER" = "postgres.\${EXPECTED_REF}"
test "$PGPORT" = "5432"
test "$PGDATABASE" = "postgres"

psql_prod() {
  psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -v ON_ERROR_STOP=1 "$@"
}
echo "DB_BIND_OK"
\`\`\`

## 1) Текущий image / health

\`\`\`bash
LIVE=/opt/dom-control/releases/dom_control_v1.0.0
ENV_FILE=/etc/dom-control/amadeus11-env
COMPOSE_PROJECT=dom-control-amadeus11
PREV_TAG="$(grep '^DOM_CONTROL_APP_IMAGE=' "$ENV_FILE" | cut -d= -f2-)"
docker image inspect "$PREV_TAG" --format 'PREV_IMAGE_ID={{.Id}}'
curl -fsS https://check.amadeus11.online/api/health
\`\`\`

Ожидание: образ \`${prevTag}\`, health ok, \`release":"DOM CONTROL V1.0.0"\`.

## 2) Backup + проверка читаемости (postgres:17)

На VPS часто установлен клиент PostgreSQL **16**, а production — **17**. Не использовать хостовый \`pg_dump\`/\`pg_restore\` 16.
Пароль только в \`PGPASSWORD\` (уже выставлен при bind); **не** передавать \`DATABASE_URL\` и не печатать пароль.

\`\`\`bash
set -euo pipefail
TS="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_DIR=/var/backups/dom-control/amadeus11
sudo install -d -m 700 "$BACKUP_DIR"
BACKUP_FILE="\${BACKUP_DIR}/pre-mig-upgrade-${short7}-\${TS}.dump"
# custom-format dump через postgres:17; пароль только из env PGPASSWORD
docker run --rm \\
  -e PGPASSWORD \\
  -e PGSSLMODE \\
  -v "\${BACKUP_DIR}:/backup" \\
  postgres:17 \\
  pg_dump -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -Fc -f "/backup/pre-mig-upgrade-${short7}-\${TS}.dump"
test -s "$BACKUP_FILE"
docker run --rm \\
  -v "\${BACKUP_DIR}:/backup:ro" \\
  postgres:17 \\
  pg_restore -l "/backup/pre-mig-upgrade-${short7}-\${TS}.dump" | head
echo "BACKUP_OK $BACKUP_FILE"
\`\`\`

## 3) Precheck (${countBefore} / ${propsExpected}) — блокирующие RAISE

\`\`\`bash
cd ${vpsPkg}
psql_prod -f sql/upgrade_precheck.sql
\`\`\`

Ожидание: \`PRECHECK_OK\`, \`migration_count=${countBefore}\`, base \`${baseVersion}\` present, package versions absent, \`properties_active=${propsExpected}\`.
При \`PRECHECK_FAIL\` — **стоп**, образ не менять.

## 4) Apply ${MIGS.length} миграции (safe resume)

\`\`\`bash
cd ${vpsPkg}
bash scripts/apply_migrations_safe.sh
\`\`\`

Скрипт: UTF-8 gate → precheck → для каждой версии **атомарный** APPLY+RECORD (одна транзакция через \`wrap-migration-atomic.mjs\`) → postcheck с RAISE.
Уже записанные версии: \`SKIP_ALREADY_APPLIED\`. Ошибка: \`STOPPED_AT=<ver>\`, следующая миграция **не** запускается; при ошибке внутри миграции registry **не** получает ложную запись.
Ожидание: count **${countAfter}**, \`POSTCHECK_OK\`, \`properties_active=${propsExpected}\`.

## 5) Load image + сверка ID с IMAGE_META

\`\`\`bash
cd ${vpsPkg}
docker load -i ${tarName}
META_ID="$(grep '^IMAGE_ID=' IMAGE_META.txt | cut -d= -f2-)"
LOADED_ID="$(docker image inspect ${tag} --format '{{.Id}}')"
ARCH="$(docker image inspect ${tag} --format '{{.Os}}/{{.Architecture}}')"
test "$LOADED_ID" = "$META_ID"
test "$ARCH" = "linux/amd64"
echo "IMAGE_LOAD_OK $LOADED_ID $ARCH"
\`\`\`

Ожидание: \`${imageId} linux/amd64\`.

## 6) Сохранить env → заменить только DOM_CONTROL_APP_IMAGE → compose up (чистое окружение)

\`\`\`bash
env -i HOME="$HOME" PATH="$PATH" USER="$USER" bash --noprofile --norc
set -euo pipefail
LIVE=/opt/dom-control/releases/dom_control_v1.0.0
ENV_FILE=/etc/dom-control/amadeus11-env
COMPOSE_PROJECT=dom-control-amadeus11
CANDIDATE=${tag}
sudo cp -a "$ENV_FILE" "\${ENV_FILE}.bak-$(date -u +%Y%m%dT%H%M%SZ)"
sudo sed -i "s|^DOM_CONTROL_APP_IMAGE=.*|DOM_CONTROL_APP_IMAGE=\${CANDIDATE}|" "$ENV_FILE"
grep '^DOM_CONTROL_APP_IMAGE=' "$ENV_FILE"
cd "$LIVE"
docker compose -p "$COMPOSE_PROJECT" -f compose.universal.yaml --env-file "$ENV_FILE" config --images
docker compose -p "$COMPOSE_PROJECT" -f compose.universal.yaml --env-file "$ENV_FILE" up -d dom-control-app dom-control-email-worker
docker compose -p "$COMPOSE_PROJECT" -f compose.universal.yaml --env-file "$ENV_FILE" ps
APP_CID="$(docker compose -p "$COMPOSE_PROJECT" -f compose.universal.yaml --env-file "$ENV_FILE" ps -q dom-control-app)"
MAIL_CID="$(docker compose -p "$COMPOSE_PROJECT" -f compose.universal.yaml --env-file "$ENV_FILE" ps -q dom-control-email-worker)"
docker inspect "$APP_CID" --format 'APP RUNNING_IMAGE={{.Config.Image}} IMAGE_ID={{.Image}}'
docker inspect "$MAIL_CID" --format 'MAIL RUNNING_IMAGE={{.Config.Image}} IMAGE_ID={{.Image}}'
\`\`\`

## 7) Health + ручной вход администратора

\`\`\`bash
curl -fsS https://check.amadeus11.online/api/health
\`\`\`

Ожидание: HTTP 200, \`release":"DOM CONTROL V1.0.0"\`.
Затем вручную: открыть \`https://check.amadeus11.online\`, войти администратором комплекса, проверить кабинет и юридические документы.

## 8) Безопасный порядок при ошибке

1. **До apply:** при ошибке precheck/backup — ничего не менять, разобрать вывод, повторить precheck.
2. **Во время apply:** при \`STOPPED_AT=<ver>\` — **не** менять \`DOM_CONTROL_APP_IMAGE\`. Уже записанные версии остаются; после исправления SQL/состояния — повторно \`bash scripts/apply_migrations_safe.sh\` (resume, \`SKIP_ALREADY_APPLIED\`). Не запускать bulk \`record_schema_migrations_upgrade.sql\` без ручной проверки схемы.
3. **После успешного apply, ошибка image/compose:** схема уже ${countAfter}; откатить только приложение на \`${prevTag}\` (раздел 9). Миграции аддитивны — откат образа **не** снимает схему.
4. **Восстановление данных:** только из \`BACKUP_FILE\` (\`pg_restore\`) при подтверждённой необходимости; не использовать fresh install / wipe.

## 9) Откат приложения (без отката схемы)

\`\`\`bash
PREV_TAG=${prevTag}
ENV_FILE=/etc/dom-control/amadeus11-env
COMPOSE_PROJECT=dom-control-amadeus11
LIVE=/opt/dom-control/releases/dom_control_v1.0.0
sudo sed -i "s|^DOM_CONTROL_APP_IMAGE=.*|DOM_CONTROL_APP_IMAGE=\${PREV_TAG}|" "$ENV_FILE"
cd "$LIVE"
docker compose -p "$COMPOSE_PROJECT" -f compose.universal.yaml --env-file "$ENV_FILE" up -d dom-control-app dom-control-email-worker
curl -fsS https://check.amadeus11.online/api/health
\`\`\`

## Состав пакета

| Файл | Назначение |
|---|---|
| \`${tarName}\` | candidate-образ |
| \`migrations/${firstVer}_*.sql\` … \`${lastVer}_*.sql\` | ${MIGS.length} новые миграции |
| \`sql/upgrade_precheck.sql\` | precheck ${countBefore} / ${propsExpected} + RAISE |
| \`sql/upgrade_postcheck.sql\` | postcheck ${countAfter} / ${propsExpected} + RAISE |
| \`sql/record_schema_migrations_upgrade.sql\` | аварийная bulk-запись (только после ручной проверки) |
| \`scripts/apply_migrations_safe.sh\` | атомарный apply+record per migration, resume-safe |
| \`scripts/wrap-migration-atomic.mjs\` | wrapper одной транзакции APPLY+RECORD |
| \`scripts/check-migrations-utf8.mjs\` | UTF-8 gate пакета |
| \`compose.universal.yaml\` | справочный |
| \`IMAGE_META.txt\` / \`SHA256SUMS\` / \`UPGRADE.md\` | метаданные |
`;

writeLf('IMAGE_META.txt', imageMeta);
writeLf('sql/upgrade_precheck.sql', precheck);
writeLf('sql/upgrade_postcheck.sql', postcheck);
writeLf('sql/record_schema_migrations_upgrade.sql', recordSql);
writeLf('scripts/apply_migrations_safe.sh', applySh);
copyTextLf(
  path.join(root, 'scripts', 'release', 'wrap-migration-atomic.mjs'),
  'scripts/wrap-migration-atomic.mjs',
);
writePackageUtf8Gate(pkgDir);
writeLf('UPGRADE.md', upgradeMd);

const sums = [];
function walk(dir, prefix = '') {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(abs, rel);
    else if (ent.name !== 'SHA256SUMS') {
      const h = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
      sums.push(`${h}  ${rel.replace(/\\/g, '/')}`);
    }
  }
}
walk(pkgDir);
sums.sort((a, b) => a.split('  ')[1].localeCompare(b.split('  ')[1]));
writeLf('SHA256SUMS', `${sums.join('\n')}\n`);

fs.rmSync(zipPath, { force: true });
execFileSync(
  'docker',
  [
    'run',
    '--rm',
    '-v',
    `${pkgDir}:/pkg:ro`,
    '-v',
    `${path.dirname(zipPath)}:/out`,
    'python:3.12-slim',
    'python',
    '-c',
    `import os,zipfile
root='/pkg'
out='/out/${path.basename(zipPath)}'
with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as z:
  for dp,_,fns in os.walk(root):
    for fn in fns:
      p=os.path.join(dp,fn)
      z.write(p, os.path.relpath(p, root).replace('\\\\','/'))
print('ZIP_OK', out, os.path.getsize(out))
`,
  ],
  { stdio: 'inherit' },
);

const zipHash = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
if (zipShaExpected && zipShaExpected !== zipHash) {
  throw new Error(`ZIP sha mismatch expected=${zipShaExpected} got=${zipHash}`);
}

// Publish digest beside the package (outside ZIP) so UPGRADE.md need not self-reference a moving hash.
fs.writeFileSync(
  `${zipPath}.sha256`,
  `${zipHash}  ${path.basename(zipPath)}\n`,
  'utf8',
);

console.log(
  JSON.stringify(
    {
      pkgDir,
      zipPath,
      zipBytes: fs.statSync(zipPath).size,
      zipSha256: zipHash,
      zipSha256File: `${zipPath}.sha256`,
      files: sums.length,
      migrations: MIGS.length,
      applyHasMigLinesPlaceholder: applySh.includes('__MIG_LINES__'),
    },
    null,
    2,
  ),
);
