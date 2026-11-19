/**
 * Read-only UI checks on :3078: pay form date window, calc labels, no "предварительн*".
 * Does NOT submit payments.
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
      await page.waitForTimeout(2000);
      return true;
    }
  }
  return false;
}

async function probe(page) {
  return page.evaluate(() => {
    const fields = document.querySelector('[data-testid="sf-payment-fields"]');
    const date = document.querySelector('[data-testid="sf-pay-effective-date"]');
    const amount = document.querySelector('[data-testid="sf-pay-amount"]');
    const calc = document.querySelector('[data-testid="sf-pay-calc"]');
    const hint = fields?.textContent || '';
    const calcText = (calc?.textContent || '').replace(/\s+/g, ' ');
    const body = document.body?.innerText || '';
    return {
      hasFields: Boolean(fields),
      hasCalc: Boolean(calc),
      min: date?.getAttribute('min') || '',
      max: date?.getAttribute('max') || '',
      value: date?.value || '',
      amount: amount?.value || '',
      hintOk: /трёх предыдущих|three previous|трите предишни/i.test(hint),
      noSofiaTech: !/Календарный день Europe\/Sofia|Calendar day in Europe\/Sofia/i.test(hint),
      noPredvarit: !/предварительн|предварително|\(preview\)/i.test(calcText + hint),
      hasDueLabel: /К оплате|Amount due|За плащане/i.test(calcText),
      hasObligation: /Итого с учётом|Total with terms|Общо според/i.test(calcText),
      calcText: calcText.slice(0, 280),
      bodyHasPredvaritPay: /предварительн.*оплат|оплат.*предварительн/i.test(body),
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
    // wait for quote autofill
    await page.waitForTimeout(2500);
    const p = await probe(page);
    note('payment_fields', p.hasFields, p.hintOk ? 'hint ok' : p.calcText);
    note('calc_block', p.hasCalc, p.calcText);
    note('date_min_max_set', Boolean(p.min && p.max && p.min < p.max), `${p.min}..${p.max}`);
    note('date_default_today', p.value === p.max, `value=${p.value} max=${p.max}`);
    note('hint_three_days', p.hintOk);
    note('no_sofia_tech_hint', p.noSofiaTech);
    note('no_preliminary_wording', p.noPredvarit && !p.bodyHasPredvaritPay);
    note('due_and_obligation_labels', p.hasDueLabel && p.hasObligation);
    const dueMatch = /К оплате\s*([0-9\s,.]+)\s*€/i.exec(p.calcText);
    const dueNum = dueMatch
      ? Number(String(dueMatch[1]).replace(/\s/g, '').replace(',', '.'))
      : NaN;
    const autofillOk =
      (dueNum === 0 && (!p.amount || Number(p.amount) === 0)) ||
      (dueNum > 0 && Math.abs(Number(p.amount) - dueNum) < 0.02);
    note('amount_matches_due', autofillOk, `amount=${p.amount} due=${dueNum}`);

    await page.screenshot({
      path: path.join(OUT, 'sf-pay-form-2027.png'),
      fullPage: false,
    });

    // try date out of range via evaluate (calendar min should block UI; set invalid)
    await page.locator('[data-testid="sf-pay-effective-date"]').fill('2020-01-01');
    await page.waitForTimeout(400);
    const err = await page.locator('[data-testid="sf-pay-date-error"]').count();
    note('ui_rejects_old_date', err > 0);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);

    await page.goto(`${BASE}/admin?section=${FEE}&tab=finance&ffYear=2027`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(2500);
    note('finance_opened_pay', await clickFirstPay(page));
    await page.waitForTimeout(2000);
    const f = await probe(page);
    note('finance_fields', f.hasFields);
    note('finance_calc', f.hasCalc);
    await page.screenshot({
      path: path.join(OUT, 'sf-pay-form-finance-2027.png'),
      fullPage: false,
    });

    const outJson = path.join(OUT, 'sf-pay-form-ui-results.json');
    fs.writeFileSync(
      outJson,
      JSON.stringify({ at: new Date().toISOString(), results }, null, 2),
    );
    console.log('WROTE', outJson);
    const failed = results.filter((r) => !r.ok);
    if (failed.length) {
      console.error('FAILED', failed);
      process.exitCode = 1;
    } else console.log('ALL_PAY_FORM_UI_CHECKS_PASSED');
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
