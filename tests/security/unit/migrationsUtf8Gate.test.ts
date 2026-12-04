import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { scanSqlUtf8, validateUtf8Buffer } from '../../../scripts/lib/sqlUtf8Gate.mjs';
import {
  assertNoOwnerDepositWallets,
  buildUpgradePostcheckSql,
  readPostcheckAssertions,
} from '../../../scripts/release/upgradePackLib.mjs';

describe('migrations UTF-8 gate', () => {
  it('accepts valid UTF-8 and rejects CP1251 Cyrillic bytes', () => {
    expect(validateUtf8Buffer(Buffer.from("has_staff_role('администрация')", 'utf8')).ok).toBe(true);
    const cp1251Admin = Buffer.from([
      ...Buffer.from("has_staff_role('"),
      0xe0, 0xe4, 0xec, 0xe8, 0xed, 0xe8, 0xf1, 0xf2, 0xf0, 0xe0, 0xf6, 0xe8, 0xff,
      ...Buffer.from("')"),
    ]);
    expect(validateUtf8Buffer(cp1251Admin).ok).toBe(false);
  });

  it('scans repo SQL trees with zero bad files', () => {
    const { badCount, files } = scanSqlUtf8();
    expect(files).toBeGreaterThan(300);
    expect(badCount).toBe(0);
  });

  it('keeps 54600 staff role literals as UTF-8 администрация/инженер', () => {
    const sql = fs.readFileSync(
      path.join(
        process.cwd(),
        'supabase/migrations/20261130354600_electricity_legal_month_rates.sql',
      ),
    );
    expect(validateUtf8Buffer(sql).ok).toBe(true);
    const text = sql.toString('utf8');
    expect(text).toContain("has_staff_role('администрация')");
    expect(text).toContain("has_staff_role('инженер')");
  });
});

describe('upgrade postcheck contract', () => {
  it('checks deposit accounts/ledger and never wallets', () => {
    const sql = buildUpgradePostcheckSql({
      versions: ['20261130353600'],
      countAfter: 372,
      props: 115,
      assertionsSql: readPostcheckAssertions(process.cwd()),
    });
    expect(sql).toMatch(/owner_deposit_accounts/);
    expect(sql).toMatch(/owner_deposit_ledger/);
    expect(sql).toMatch(/POSTCHECK_FAIL/);
    assertNoOwnerDepositWallets(sql);
  });
});
