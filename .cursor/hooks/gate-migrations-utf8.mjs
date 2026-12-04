#!/usr/bin/env node
/**
 * Cursor beforeShellExecution gate: block commit/build/pack commands when SQL is not UTF-8.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const gate = path.join(root, 'scripts', 'check-migrations-utf8.mjs');

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  input += chunk;
});
process.stdin.on('end', () => {
  let payload = {};
  try {
    payload = JSON.parse(input || '{}');
  } catch {
    payload = {};
  }
  const command = String(payload.command ?? payload.cmd ?? '');
  const interesting =
    /\bgit\s+commit\b/i.test(command) ||
    /\bnpm\s+run\s+build\b/i.test(command) ||
    /\bnpm\s+run\s+pretest\b/i.test(command) ||
    /build-upgrade-pack/i.test(command) ||
    /scripts[\\/]+release/i.test(command) ||
    /\bdocker\s+build(\s|x\b)/i.test(command);

  if (!interesting) {
    process.stdout.write(JSON.stringify({ permission: 'allow' }));
    return;
  }

  const result = spawnSync(process.execPath, [gate], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.status === 0) {
    process.stdout.write(JSON.stringify({ permission: 'allow' }));
    return;
  }
  const detail = (result.stderr || result.stdout || 'UTF-8 gate failed').trim().slice(0, 1800);
  process.stdout.write(
    JSON.stringify({
      permission: 'deny',
      user_message: `UTF-8 migration gate blocked this command.\n${detail}`,
    }),
  );
});
