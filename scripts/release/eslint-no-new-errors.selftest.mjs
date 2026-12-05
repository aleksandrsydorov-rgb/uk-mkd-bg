/**
 * Proves lint:no-new fails when a fresh ESLint error is introduced.
 * Does not change `npm run lint` and does not rewrite the frozen release baseline.
 *
 * Creates a temporary source file with an intentional prefer-const violation,
 * writes a temp baseline from a clean tree snapshot, then asserts the gate fails.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const probeRel = 'src/lib/_eslint_no_new_probe.ts';
const probeAbs = path.join(ROOT, probeRel);
const baselineTmp = path.join(ROOT, 'tmp-eslint-no-new-selftest-baseline.json');
const gate = path.join(__dirname, 'eslint-no-new-errors.mjs');

function runGate(extraArgs = []) {
  return spawnSync(process.execPath, [gate, ...extraArgs], {
    cwd: ROOT,
    encoding: 'utf8',
  });
}

function cleanup() {
  try {
    fs.unlinkSync(probeAbs);
  } catch {
    /* ignore */
  }
}

cleanup();

// 1) Write baseline from current tree (no probe).
const w = runGate(['--write-baseline', '--baseline', baselineTmp]);
if (w.status !== 0) {
  console.error(w.stdout || w.stderr);
  process.exit(2);
}

// 2) Introduce a new prefer-const error outside baseline.
fs.writeFileSync(
  probeAbs,
  `/* eslint-disable @typescript-eslint/no-unused-vars */\nexport function eslintNoNewProbe() {\n  let shouldBeConst = 1;\n  return shouldBeConst;\n}\n`,
  'utf8',
);

const fail = runGate(['--baseline', baselineTmp]);
cleanup();

if (fail.status === 0) {
  console.error('SELFTEST_FAIL: gate passed despite intentional new ESLint error');
  console.error(fail.stdout);
  process.exit(1);
}

let parsed;
try {
  parsed = JSON.parse(fail.stdout);
} catch {
  console.error('SELFTEST_FAIL: gate did not print JSON');
  console.error(fail.stdout || fail.stderr);
  process.exit(1);
}

const novelHit = (parsed.novel || []).some((fp) => String(fp).includes(probeRel.replace(/\\/g, '/')));
if (!novelHit && parsed.novelCount < 1) {
  console.error('SELFTEST_FAIL: expected novel fingerprints for probe file');
  console.error(fail.stdout);
  process.exit(1);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      selftest: 'eslint-no-new-errors blocks intentional new error',
      novelCount: parsed.novelCount,
      sample: (parsed.novel || []).slice(0, 3),
    },
    null,
    2,
  ),
);
process.exit(0);
