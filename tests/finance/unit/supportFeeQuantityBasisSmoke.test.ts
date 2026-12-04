import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SQL = path.join(ROOT, 'supabase', 'support_fee_quantity_basis_smoke.sql');
const SCRIPT = path.join(ROOT, 'scripts', 'smoke-support-fee-quantity-basis.mjs');
const CONTAINER =
  process.env.SF_QB_SMOKE_DB_CONTAINER || 'supabase_db_amadeus11-rc8-firstrun-e2e';

function dockerDbUp(): boolean {
  const r = spawnSync(
    'docker',
    ['exec', CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-tAc', 'select 1'],
    { encoding: 'utf8' },
  );
  return r.status === 0 && String(r.stdout).trim() === '1';
}

describe('Support fee quantity_basis SQL smoke', () => {
  it('smoke file covers first-run, change, and both charge paths', () => {
    expect(existsSync(SQL)).toBe(true);
    const sql = readFileSync(SQL, 'utf8');
    expect(sql).toContain('first_run_tariff_prep_ok');
    expect(sql).toContain("quantity_basis', 'gross_area'");
    expect(sql).toContain("quantity_basis', 'ideal_parts_area'");
    expect(sql).toContain('cancel_future_tariff_version');
    expect(sql).toContain('p_quantity_basis');
    expect(sql).toContain("'ideal_parts_area'");
    expect(sql).toContain('finalize_support_fee_assessment');
    expect(sql).toContain('quantity_basis_snapshot');
    expect(sql).toContain('SMOKE support_fee_quantity_basis PASSED');
    expect(sql).toMatch(/begin;/i);
    expect(sql).toMatch(/rollback;/i);
  });

  const dbReady = dockerDbUp();

  it.skipIf(!dbReady)('runs against local firstrun DB', () => {
    expect(existsSync(SCRIPT)).toBe(true);
    const r = spawnSync(process.execPath, [SCRIPT], {
      encoding: 'utf8',
      cwd: ROOT,
      env: process.env,
      timeout: 120_000,
    });
    const out = `${r.stdout || ''}\n${r.stderr || ''}`;
    if (r.status !== 0) {
      throw new Error(`quantity_basis smoke failed (status ${r.status}):\n${out}`);
    }
    expect(out).toContain('smoke#firstrun OK');
    expect(out).toContain('smoke#change OK');
    expect(out).toContain('smoke#charge_ideal OK');
    expect(out).toContain('smoke#charge_gross OK');
    expect(out).toContain('SMOKE support_fee_quantity_basis PASSED');
  });
});
