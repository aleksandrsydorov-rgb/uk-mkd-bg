/**
 * Read-only UI checks for support-fee pay calc + individual terms on :3078.
 * Locked: real clock + billing 2027 (before 01 Jan 2027 Sofia).
 * Unlocked: Date mock to 01 Jan 2027 00:05 Sofia — test-only, not a product bypass.
 * Does NOT create payments / terms / charges / emails.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const FEE = encodeURIComponent('такса');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

/** 2027-01-01 00:05 Europe/Sofia = 2026-12-31 22:05Z */
const UNLOCK_MOCK_ISO = '2026-12-31T22:05:00.000Z';

const results = [];
function note(check, ok, detail = '') {
  results.push({ check, ok, detail: String(detail) });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, detail);
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('input[type="email"]', { timeout: 30000 });
  await page.locator('input[type="email"]').first().fill(EMAIL);
  await page.locator('input[type="password"]').first().fill(PASS);
  await Promise.all([
    page.waitForURL(/\/admin/, { timeout: 90000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
  await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 60000 });
}

async function clickFirstPay(page) {
  const btns = page.locator('main button[aria-label]');
  const n = await btns.count();
  for (let i = 0; i < n; i++) {
    const label = (await btns.nth(i).getAttribute('aria-label')) || '';
    if (/оплат|payment|плащ/i.test(label)) {
      await btns.nth(i).click();
      await page.waitForTimeout(1500);
      return true;
    }
  }
  const fallback = page.locator('main table tbody tr td:last-child button').first();
  if (await fallback.count()) {
    await fallback.click();
    await page.waitForTimeout(1500);
    return true;
  }
  return false;
}

async function openPay(page, { year, tab }) {
  const yearKey = tab === 'finance' ? 'ffYear' : 'sfYear';
  const url = `${BASE}/admin?section=${FEE}&tab=${tab}&${yearKey}=${year}`;
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(2800);
  return clickFirstPay(page);
}

async function probeTerms(page) {
  return page.evaluate(() => {
    const calc = document.querySelector('[data-testid="sf-pay-calc-terms"]');
    const terms = document.querySelector('[data-testid="sf-individual-terms"]');
    const locked = document.querySelector('[data-testid="sf-terms-locked"]');
    const surcharge = document.querySelector('[data-testid="sf-terms-surcharge"]');
    const body = document.body?.innerText || '';
    return {
      hasCalc: Boolean(calc),
      hasTerms: Boolean(terms),
      unlocked: terms?.getAttribute('data-terms-unlocked') ?? null,
      lockedMsg: Boolean(locked),
      lockedText: locked?.textContent?.trim() ?? '',
      surchargeDisabled: surcharge ? surcharge.disabled : null,
      hasObligationYear: /Год обязательства|Obligation year|Година на задължението/i.test(body),
      hasReceivedAmount: /Полученная сумма|Received amount|Получена сума/i.test(body),
      calcText: (calc?.textContent || '').replace(/\s+/g, ' ').slice(0, 220),
    };
  });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    // --- Locked (real clock) ---
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await login(page);
    const openedLocked = await openPay(page, { year: 2027, tab: 'payments' });
    note('opened_pay_locked_2027', openedLocked);
    let p = await probeTerms(page);
    note('calc_locked', p.hasCalc, p.calcText);
    note('terms_locked_attr', p.unlocked === '0', `unlocked=${p.unlocked}`);
    note('terms_locked_msg', p.lockedMsg, p.lockedText);
    note('terms_locked_disabled', p.surchargeDisabled === true, `disabled=${p.surchargeDisabled}`);
    note('obligation_year_label', p.hasObligationYear);
    note('received_amount_label', p.hasReceivedAmount);
    if (p.hasTerms) {
      await page.screenshot({ path: path.join(OUT, 'sf-terms-locked-2027.png'), fullPage: false });
      await page
        .locator('[data-testid="sf-pay-calc-terms"]')
        .first()
        .screenshot({ path: path.join(OUT, 'sf-pay-calc-locked.png') })
        .catch(() => {});
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    // --- Finance entry (real clock, still locked for 2027) ---
    const openedFin = await openPay(page, { year: 2027, tab: 'finance' });
    note('opened_finance_pay', openedFin);
    p = await probeTerms(page);
    note('finance_calc_present', p.hasCalc, p.calcText);
    note('finance_terms_present', p.hasTerms);
    note('finance_terms_locked', p.unlocked === '0' && p.lockedMsg, `unlocked=${p.unlocked}`);
    if (p.hasCalc) {
      await page.screenshot({ path: path.join(OUT, 'sf-terms-finance-pay.png'), fullPage: false });
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    // --- Unlocked preview via __SF_TERMS_TEST_NOW__ (does not affect auth or RPCs) ---
    await page.close();
    const uctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await uctx.addInitScript((iso) => {
      window.__SF_TERMS_TEST_NOW__ = iso;
    }, UNLOCK_MOCK_ISO);
    const upage = await uctx.newPage();
    await login(upage);
    const openedUnlock = await openPay(upage, { year: 2027, tab: 'payments' });
    note('opened_pay_unlocked_mock', openedUnlock);
    p = await probeTerms(upage);
    note('terms_unlocked_attr', p.unlocked === '1', `unlocked=${p.unlocked}`);
    note('terms_unlocked_no_msg', !p.lockedMsg);
    note('terms_unlocked_enabled', p.surchargeDisabled === false, `disabled=${p.surchargeDisabled}`);
    if (p.hasTerms) {
      await upage.screenshot({ path: path.join(OUT, 'sf-terms-unlocked-2027-mock.png'), fullPage: false });
    }
    await uctx.close();

    const outJson = path.join(OUT, 'sf-terms-ui-results.json');
    fs.writeFileSync(
      outJson,
      JSON.stringify(
        {
          at: new Date().toISOString(),
          unlockMockIso: UNLOCK_MOCK_ISO,
          note: 'Unlocked UI uses Date mock only; server lock uses uk.support_fee_test_as_of (ROLLBACK).',
          results,
        },
        null,
        2,
      ),
    );
    console.log('WROTE', outJson);
    const failed = results.filter((r) => !r.ok);
    if (failed.length) {
      console.error('FAILED', failed);
      process.exitCode = 1;
    } else {
      console.log('ALL_UI_CHECKS_PASSED');
    }
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
