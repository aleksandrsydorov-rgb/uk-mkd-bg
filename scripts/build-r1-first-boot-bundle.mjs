#!/usr/bin/env node
/**
 * Bundle installer CLI for release packages (no node_modules on VPS).
 * Output: distribution/universal-fresh/bin/r1-first-boot.mjs (Node.js 22+ ESM).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, chmodSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'scripts', 'r1-first-boot.mjs');
const outDir = join(root, 'distribution', 'universal-fresh', 'bin');
const outFile = join(outDir, 'r1-first-boot.mjs');

mkdirSync(outDir, { recursive: true });

const esbuildJs = join(root, 'node_modules', 'esbuild', 'bin', 'esbuild');
const cmd = existsSync(esbuildJs)
  ? [process.execPath, esbuildJs]
  : ['npx', '--yes', 'esbuild'];

const args = [
  entry,
  '--bundle',
  '--platform=node',
  '--target=node18',
  '--format=esm',
  `--outfile=${outFile}`,
  '--banner:js=#!/usr/bin/env node',
  '--legal-comments=none',
];

const r = spawnSync(cmd[0], [...cmd.slice(1), ...args], {
  cwd: root,
  stdio: 'inherit',
  shell: process.platform === 'win32' && cmd[0] === 'npx',
});
if (r.status !== 0) process.exit(r.status || 1);

// Ensure a single shebang as the first line and LF endings for Linux VPS.
let body = readFileSync(outFile, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
// Drop UTF-8 BOM and any duplicate shebang lines esbuild/banner may leave.
body = body.replace(/^\uFEFF/, '');
const lines = body.split('\n');
while (lines.length && /^#!/.test(lines[0].trim()) === false && lines[0].trim() === '') {
  lines.shift();
}
while (lines.length && /^#!/.test(lines[0])) {
  lines.shift();
}
body = `#!/usr/bin/env node\n${lines.join('\n')}`;
writeFileSync(outFile, body, 'utf8');
try {
  chmodSync(outFile, 0o755);
} catch {
  /* Windows may ignore mode */
}

const bytes = readFileSync(outFile).length;
if (!body.includes('@supabase') && !body.includes('createClient')) {
  console.error('BUNDLE_SMOKE_FAIL: createClient not found in bundle');
  process.exit(2);
}
console.log(`FIRST_BOOT_BUNDLE_OK path=${outFile} bytes=${bytes}`);
