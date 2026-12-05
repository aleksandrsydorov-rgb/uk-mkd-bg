/**
 * Temporary mandatory ESLint gate for AMADEUS 11 upgrade (owner decision):
 * block *new* ESLint errors relative to the frozen baseline (273 historical).
 *
 * Full-zero gate remains available as `npm run lint` and must still be reported
 * separately as FAIL until historical debt is paid. This script never changes
 * `npm run lint`, never auto-writes the baseline, and never ignores novel errors.
 *
 * Gate: fail if the working tree introduces any ESLint *error* fingerprint that is absent
 * from the frozen baseline JSON. Removals (debt pay-down) are allowed.
 *
 * Fingerprint: relPath|ruleId|line|column
 *
 * Usage:
 *   npm run lint:no-new
 *   node scripts/release/eslint-no-new-errors.mjs --baseline path/to.json
 *   node scripts/release/eslint-no-new-errors.mjs --write-baseline   # manual only; not wired to npm
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const DEFAULT_BASELINE = path.join(__dirname, 'eslint-error-baseline.json');

function relFromAbs(abs) {
  const norm = abs.split(/[/\\]/).join('/');
  const marker = 'uk-mkd-bg-r1-rc8-reconstruct-013610/';
  const i = norm.indexOf(marker);
  return i >= 0 ? norm.slice(i + marker.length) : path.relative(ROOT, abs).split(/[/\\]/).join('/');
}

function collectErrors() {
  const outPath = path.join(ROOT, 'tmp-eslint-no-new-scan.json');
  const r = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['eslint', '.', '-f', 'json', '-o', outPath],
    { cwd: ROOT, encoding: 'utf8', shell: true },
  );
  if (!fs.existsSync(outPath)) {
    console.error('ESLINT_NO_NEW_FAIL: eslint JSON output missing');
    console.error(r.stderr || r.stdout || '');
    process.exit(2);
  }
  const raw = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  /** @type {string[]} */
  const fps = [];
  for (const f of raw) {
    const rel = relFromAbs(f.filePath);
    for (const m of f.messages || []) {
      if (m.severity !== 2) continue;
      fps.push(`${rel}|${m.ruleId || 'syntax'}|${m.line}|${m.column}`);
    }
  }
  // Preserve multiplicity in the written baseline when requested; comparisons use a Set.
  fps.sort();
  return { fps, uniqueCount: new Set(fps).size, exitHint: r.status };
}

function main() {
  const args = process.argv.slice(2);
  const write = args.includes('--write-baseline');
  const bi = args.indexOf('--baseline');
  const baselinePath = bi >= 0 ? path.resolve(args[bi + 1]) : DEFAULT_BASELINE;

  const { fps, uniqueCount } = collectErrors();

  if (write) {
    const payload = {
      schema: 'eslint-error-baseline/v1',
      note: 'Frozen ESLint error fingerprints (273 messages / unique fingerprints may be fewer when ESLint emits duplicates). Temporary mandatory gate for this upgrade is lint:no-new; full `npm run lint` stays unchanged and is reported separately until debt is cleared.',
      generatedAt: new Date().toISOString(),
      errorCount: fps.length,
      uniqueFingerprintCount: uniqueCount,
      fingerprints: fps,
    };
    fs.writeFileSync(baselinePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    console.log(
      JSON.stringify(
        { ok: true, mode: 'write-baseline', baselinePath, errorCount: fps.length, uniqueFingerprintCount: uniqueCount },
        null,
        2,
      ),
    );
    process.exit(0);
  }

  if (!fs.existsSync(baselinePath)) {
    console.error(`ESLINT_NO_NEW_FAIL: baseline missing at ${baselinePath}`);
    process.exit(2);
  }
  const baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8'));
  const known = new Set(baseline.fingerprints || []);
  const currentSet = new Set(fps);
  const novel = [...currentSet].filter((fp) => !known.has(fp)).sort();
  const retired = [...known].filter((fp) => !currentSet.has(fp)).sort();

  const ok = novel.length === 0;
  console.log(
    JSON.stringify(
      {
        ok,
        gate: 'eslint-no-new-errors',
        temporaryMandatoryForUpgrade: true,
        fullLintScriptUnchanged: 'npm run lint',
        baselinePath,
        baselineMessageCount: (baseline.fingerprints || []).length,
        baselineUniqueCount: known.size,
        currentMessageCount: fps.length,
        currentUniqueCount: currentSet.size,
        novelCount: novel.length,
        retiredCount: retired.length,
        novel: novel.slice(0, 50),
      },
      null,
      2,
    ),
  );
  process.exit(ok ? 0 : 1);
}

main();
