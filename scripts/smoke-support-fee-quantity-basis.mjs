/**
 * Run support_fee quantity_basis SQL smoke against the local firstrun DB.
 * Usage: node scripts/smoke-support-fee-quantity-basis.mjs
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const sqlPath = path.join(root, 'supabase', 'support_fee_quantity_basis_smoke.sql');
const container =
  process.env.SF_QB_SMOKE_DB_CONTAINER || 'supabase_db_amadeus11-rc8-firstrun-e2e';

if (!fs.existsSync(sqlPath)) {
  console.error('missing', sqlPath);
  process.exit(1);
}

const sql = fs.readFileSync(sqlPath);
const r = spawnSync(
  'docker',
  ['exec', '-i', container, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'],
  { input: sql, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
);

process.stdout.write(r.stdout || '');
process.stderr.write(r.stderr || '');

if (r.error) {
  console.error(r.error.message);
  process.exit(1);
}
if (r.status !== 0) {
  process.exit(r.status ?? 1);
}

if (!String(r.stderr || r.stdout || '').includes('SMOKE support_fee_quantity_basis PASSED')) {
  console.error('smoke finished without PASS notice');
  process.exit(1);
}

console.log('OK');
