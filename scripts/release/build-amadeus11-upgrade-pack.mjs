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
  readPrecheckAssertions,
  renderSafeApplyScript,
  writePackageUtf8Gate,
} from './upgradePackLib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const envPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, 'tmp', 'pack-quantity-basis.env');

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

const MIGS = [
  '20261130355000_fix_complex_branding_storage_rls.sql',
  '20261130355100_support_fee_quantity_basis.sql',
  '20261130355200_support_fee_quantity_basis_publish.sql',
  '20261130355300_fix_first_run_publish_quantity_basis.sql',
];
const versions = MIGS.map((f) => f.slice(0, 14));

function writeLf(rel, content) {
  const abs = path.join(pkgDir, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const body = String(content).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  fs.writeFileSync(abs, body.endsWith('\n') ? body : `${body}\n`, 'utf8');
  if (fs.readFileSync(abs).includes(0x0d)) throw new Error(`CRLF detected in ${rel}`);
}

fs.rmSync(pkgDir, { recursive: true, force: true });
fs.mkdirSync(pkgDir, { recursive: true });

const tarSrc = path.join(root, 'tmp', tarName);
if (!fs.existsSync(tarSrc)) throw new Error(`missing docker tar: ${tarSrc}`);
fs.copyFileSync(tarSrc, path.join(pkgDir, tarName));
fs.copyFileSync(
  path.join(root, 'distribution', 'universal-fresh', 'compose.universal.yaml'),
  path.join(pkgDir, 'compose.universal.yaml'),
);

for (const name of MIGS) {
  const src = path.join(root, 'supabase', 'migrations', name);
  if (!fs.existsSync(src)) throw new Error(`missing migration ${name}`);
  fs.mkdirSync(path.join(pkgDir, 'migrations'), { recursive: true });
  fs.copyFileSync(src, path.join(pkgDir, 'migrations', name));
}

const imageMeta = `PRODUCT=DOM CONTROL V1.0.0
GIT_SHA=${sha}
IMAGE_TAG=${tag}
IMAGE_ID=${imageId}
PLATFORM=linux/amd64
MIGRATIONS=${versions.join(',')}
EXPECTED_MIGRATION_COUNT_BEFORE=372
EXPECTED_MIGRATION_COUNT_AFTER=376
EXPECTED_PROPERTIES_ACTIVE=115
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
    (v, i) =>
      `select exists(select 1 from supabase_migrations.schema_migrations where version = '${v}') as has_${String(550 + i).padStart(3, '0')};`,
  )
  .join('\n');

const precheck = `-- Precheck before applying 20261130355000..55300 on existing Amadeus 11 complex.
-- Expect: migration_count=372, new versions absent, properties_active=115.

select count(*)::bigint as migration_count from supabase_migrations.schema_migrations;

select exists(
  select 1 from supabase_migrations.schema_migrations where version = '20261130354900'
) as has_549_base;

${hasLines}

select count(*)::bigint as properties_active
from public.properties
where archived_at is null;

select has_table_privilege('authenticated', 'public.staff', 'select') as auth_can_select_staff;

-- Hard assertions (RAISE on failure)
${readPrecheckAssertions(root)}
`;

const postcheck = buildUpgradePostcheckSql({
  versions,
  countAfter: 376,
  props: 115,
  assertionsSql: readPostcheckAssertions(root),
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
  countBefore: 372,
  countAfter: 376,
  props: 115,
  baseVersion: '20261130354900',
  migFiles: MIGS,
});

const short7 = short12.slice(0, 7);
const zipFileName = `${pkgName}.zip`;
const upgradeMd = `# DOM CONTROL V1.0.0 — ручное обновление «Амадеус 11» (${short7})

**Только ручной upgrade существующей production-БД.** Не \`apply_fresh_db.sh\`, не fresh install, не wipe.
Не менять Caddy, домен \`check.amadeus11.online\`, host-порт, секреты (кроме \`DOM_CONTROL_APP_IMAGE\`).
Продукт остаётся **DOM CONTROL V1.0.0**. Старые миграции **не** повторять (база \`20261130354900\` уже на production). В пакете только 4 новые миграции \`55000\`–\`55300\`.

| | |
|---|---|
| Git SHA | \`${sha}\` |
| Candidate tag | \`${tag}\` |
| Candidate Image ID | \`${imageId}\` |
| Previous tag | \`${prevTag}\` |
| Previous Image ID | \`${prevId}\` |
| Platform | \`linux/amd64\` |
| ZIP (локально) | см. IMAGE_META / отчёт релиза; на VPS: \`/opt/dom-control/upgrades/${zipFileName}\` |
| ZIP SHA256 | **заполнить после сборки из отчёта релиза** (сверить с \`sha256sum\` файла) |
| Supabase project ref | \`qxtvybxcctqplhxjtyhh\` |
| Сайт | \`https://check.amadeus11.online\` |
| Новые миграции | \`20261130355000\` … \`20261130355300\` (4 шт.) |
| Ожидаемый count до / после | **372 → 376** |
| Апартаменты | **115** |
| Compose project | \`dom-control-amadeus11\` |
| LIVE | \`/opt/dom-control/releases/dom_control_v1.0.0\` |
| App env | \`/etc/dom-control/amadeus11-env\` |
| Каталог пакета на VPS | \`${vpsPkg}\` |

### Состав этого candidate

1. Такса поддержки: \`quantity_basis\` (\`gross_area\` / \`ideal_parts_area\`).
2. Storage RLS: \`is_active_complex_logo_path\` для \`complex_branding_select\` (квитанции).
3. UTF-8 gate миграций в репозитории/пакете.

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

## 2) Backup + проверка читаемости

\`\`\`bash
set -euo pipefail
TS="$(date -u +%Y%m%dT%H%M%SZ)"
BACKUP_DIR=/var/backups/dom-control/amadeus11
sudo install -d -m 700 "$BACKUP_DIR"
BACKUP_FILE="\${BACKUP_DIR}/pre-mig-upgrade-${short7}-\${TS}.dump"
# custom-format dump через тот же bind, что и psql_prod
pg_dump -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -Fc -f "$BACKUP_FILE"
test -s "$BACKUP_FILE"
pg_restore -l "$BACKUP_FILE" | head
echo "BACKUP_OK $BACKUP_FILE"
\`\`\`

## 3) Precheck (372 / 115) — блокирующие RAISE

\`\`\`bash
cd ${vpsPkg}
psql_prod -f sql/upgrade_precheck.sql
\`\`\`

Ожидание: \`PRECHECK_OK\`, \`migration_count=372\`, \`has_549_base=t\`, \`has_550\`…\`has_553=f\`, \`properties_active=115\`.
При \`PRECHECK_FAIL\` — **стоп**, образ не менять.

## 4) Apply 4 миграции (safe resume)

\`\`\`bash
cd ${vpsPkg}
bash scripts/apply_migrations_safe.sh
\`\`\`

Скрипт: UTF-8 gate → precheck → для каждой версии APPLY затем RECORD → postcheck с RAISE.
Уже записанные версии: \`SKIP_ALREADY_APPLIED\`. Ошибка: \`STOPPED_AT=<version>\`, следующая миграция **не** запускается.
Ожидание: count **376**, \`POSTCHECK_OK\`, \`properties_active=115\`.

## 5) Load image + проверка

\`\`\`bash
cd ${vpsPkg}
docker load -i ${tarName}
docker image inspect ${tag} --format '{{.Id}} {{.Os}}/{{.Architecture}}'
\`\`\`

Ожидание: \`${imageId} linux/amd64\`.

## 6) Переключение ENV + обновление app и email-worker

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
docker compose -p "$COMPOSE_PROJECT" -f compose.universal.yaml --env-file "$ENV_FILE" up -d dom-control-app dom-control-email-worker
docker compose -p "$COMPOSE_PROJECT" -f compose.universal.yaml --env-file "$ENV_FILE" ps
APP_CID="$(docker compose -p "$COMPOSE_PROJECT" -f compose.universal.yaml --env-file "$ENV_FILE" ps -q dom-control-app)"
MAIL_CID="$(docker compose -p "$COMPOSE_PROJECT" -f compose.universal.yaml --env-file "$ENV_FILE" ps -q dom-control-email-worker)"
docker inspect "$APP_CID" --format 'APP RUNNING_IMAGE={{.Config.Image}} IMAGE_ID={{.Image}}'
docker inspect "$MAIL_CID" --format 'MAIL RUNNING_IMAGE={{.Config.Image}} IMAGE_ID={{.Image}}'
\`\`\`

## 7) Финальный Health API

\`\`\`bash
curl -fsS https://check.amadeus11.online/api/health
\`\`\`

Ожидание: HTTP 200, \`release":"DOM CONTROL V1.0.0"\`.

## 8) Безопасный порядок при ошибке

1. **До apply:** при ошибке precheck/backup — ничего не менять, разобрать вывод, повторить precheck.
2. **Во время apply:** при \`STOPPED_AT=<ver>\` — **не** менять \`DOM_CONTROL_APP_IMAGE\`. Уже записанные версии остаются; после исправления SQL/состояния — повторно \`bash scripts/apply_migrations_safe.sh\` (resume, \`SKIP_ALREADY_APPLIED\`). Не запускать bulk \`record_schema_migrations_upgrade.sql\` без ручной проверки схемы.
3. **После успешного apply, ошибка image/compose:** схема уже 376; откатить только приложение на \`${prevTag}\` (раздел 9). Миграции аддитивны — откат образа **не** снимает схему.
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
| \`migrations/20261130355000_*.sql\` … \`55300_*.sql\` | 4 новые миграции |
| \`sql/upgrade_precheck.sql\` | precheck 372 / 115 + RAISE |
| \`sql/upgrade_postcheck.sql\` | postcheck 376 / 115 + RAISE |
| \`sql/record_schema_migrations_upgrade.sql\` | аварийная bulk-запись (только после ручной проверки) |
| \`scripts/apply_migrations_safe.sh\` | apply+record per migration, resume-safe |
| \`scripts/check-migrations-utf8.mjs\` | UTF-8 gate пакета |
| \`compose.universal.yaml\` | справочный |
| \`IMAGE_META.txt\` / \`SHA256SUMS\` / \`UPGRADE.md\` | метаданные |
`;

writeLf('IMAGE_META.txt', imageMeta);
writeLf('sql/upgrade_precheck.sql', precheck);
writeLf('sql/upgrade_postcheck.sql', postcheck);
writeLf('sql/record_schema_migrations_upgrade.sql', recordSql);
writeLf('scripts/apply_migrations_safe.sh', applySh);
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

// Patch UPGRADE.md with concrete ZIP sha (rewrite + refresh SHA256SUMS entry for UPGRADE.md).
const upgradeFinal = fs
  .readFileSync(path.join(pkgDir, 'UPGRADE.md'), 'utf8')
  .replace(
    /\*\*заполнить после сборки из отчёта релиза\*\* \(сверить с `sha256sum` файла\)/,
    `\`${zipHash}\``,
  );
writeLf('UPGRADE.md', upgradeFinal);
const sums2 = [];
function walk2(dir, prefix = '') {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) walk2(abs, rel);
    else if (ent.name !== 'SHA256SUMS') {
      const h = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
      sums2.push(`${h}  ${rel.replace(/\\/g, '/')}`);
    }
  }
}
walk2(pkgDir);
sums2.sort((a, b) => a.split('  ')[1].localeCompare(b.split('  ')[1]));
writeLf('SHA256SUMS', `${sums2.join('\n')}\n`);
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
const zipHash2 = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');

console.log(
  JSON.stringify(
    {
      pkgDir,
      zipPath,
      zipBytes: fs.statSync(zipPath).size,
      zipSha256: zipHash2,
      files: sums2.length,
      migrations: MIGS.length,
      applyHasMigLinesPlaceholder: applySh.includes('__MIG_LINES__'),
    },
    null,
    2,
  ),
);
