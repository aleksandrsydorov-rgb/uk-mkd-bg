/**
 * Read-only UI checks on :3078 for pay calc + locked individual terms.
 * Unlocked UI clock is covered by unit tests via previewNow prop — no window/URL hook.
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
  return false;
}

async function probe(page) {
  return page.evaluate(() => {
    const terms = document.querySelector('[data-testid="sf-individual-terms"]');
    const calc = document.querySelector('[data-testid="sf-pay-calc-terms"]');
    const locked = document.querySelector('[data-testid="sf-terms-locked"]');
    const surcharge = document.querySelector('[data-testid="sf-terms-surcharge"]');
    const body = document.body?.innerText || '';
    return {
      hasCalc: Boolean(calc),
      hasTerms: Boolean(terms),
      unlocked: terms?.getAttribute('data-terms-unlocked') ?? null,
      lockedMsg: Boolean(locked),
      surchargeDisabled: surcharge ? surcharge.disabled : null,
      hasWindowHook: typeof window.__SF_TERMS_TEST_NOW__ !== 'undefined',
      hasObligationYear: /Год обязательства|Obligation year|Година на задължението/i.test(body),
      hasReceivedAmount: /Полученная сумма|Received amount|Получена сума/i.test(body),
      calcText: (calc?.textContent || '').replace(/\s+/g, ' ').slice(0, 220),
    };
  });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await login(page);
    await page.goto(`${BASE}/admin?section=${FEE}&tab=payments&sfYear=2027`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(2800);
    note('opened_pay', await clickFirstPay(page));
    const p = await probe(page);
    note('calc_present', p.hasCalc, p.calcText);
    note('terms_locked', p.unlocked === '0' && p.lockedMsg);
    note('terms_disabled', p.surchargeDisabled === true);
    note('no_window_time_hook', p.hasWindowHook === false);
    note('obligation_year', p.hasObligationYear);
    note('received_amount', p.hasReceivedAmount);
    if (p.hasTerms) {
      await page.screenshot({ path: path.join(OUT, 'sf-terms-locked-2027.png'), fullPage: false });
    }

    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.goto(`${BASE}/admin?section=${FEE}&tab=finance&ffYear=2027`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(2800);
    note('finance_opened_pay', await clickFirstPay(page));
    const f = await probe(page);
    note('finance_calc', f.hasCalc);
    note('finance_terms_locked', f.unlocked === '0' && f.lockedMsg);
    if (f.hasCalc) {
      await page.screenshot({ path: path.join(OUT, 'sf-terms-finance-pay.png'), fullPage: false });
    }

    const outJson = path.join(OUT, 'sf-terms-ui-results.json');
    fs.writeFileSync(outJson, JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
    console.log('WROTE', outJson);
    const failed = results.filter((r) => !r.ok);
    if (failed.length) {
      console.error('FAILED', failed);
      process.exitCode = 1;
    } else console.log('ALL_UI_CHECKS_PASSED');
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
