/**
 * Verify «Такса поддержки» dual-entry UX on :3078 (read-only).
 * Screenshots: overview, charges, payments, history, finance, history shell.
 * Does NOT run charge/payment RPCs.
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
  results.push({ check, ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, typeof detail === 'string' ? detail : JSON.stringify(detail));
}

async function login(page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await Promise.all([
        page.waitForURL(/\/admin/, { timeout: 90000 }),
        page.locator('button[type="submit"]').first().click(),
      ]);
      await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 60000 });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(1500);
    }
  }
}

async function gotoFee(page, tab) {
  await page.goto(`${BASE}/admin?section=${FEE}&tab=${tab}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2800);
}

async function snapMain(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function pageProbe(page) {
  return page.evaluate(() => {
    const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
    const ths = [...document.querySelectorAll('main table thead th')].map((t) =>
      (t.textContent || '').trim().replace(/\s+/g, ' '),
    );
    const rows = document.querySelectorAll('main table tbody tr').length;
    const tabs = [...document.querySelectorAll('main a, main button, main [role="tab"]')]
      .map((el) => (el.textContent || '').trim())
      .filter((t) =>
        /^(Обзор|Overview|Преглед|Начисления|Charges|Начисления|Оплаты|Payments|Плащания|История|History)$/i.test(
          t,
        ),
      );
    const hasModuleTabs =
      /Обзор|Overview|Преглед/i.test(body.slice(0, 2000)) &&
      /Начисл|Charge/i.test(body.slice(0, 2000)) &&
      /Оплат|Payment|Плащ/i.test(body.slice(0, 2000)) &&
      /История|History/i.test(body.slice(0, 2000));
    const hasCards =
      (/Текущий тариф|Current tariff|Текуща тарифа/i.test(body.slice(0, 2500)) &&
        /Открыть тариф|Open tariff|Отвори тарифа/i.test(body.slice(0, 2500))) ||
      (/Начислено за|Charged for|Начислени за/i.test(body.slice(0, 2500)) &&
        /Задолженность|Outstanding|Задължени/i.test(body.slice(0, 2500)));
    const payBtns = [...document.querySelectorAll('main button[aria-label]')].filter((b) =>
      /оплат|payment|плащ/i.test(b.getAttribute('aria-label') || ''),
    ).length;
    const title = /Такса поддержки|Support fee|Такса за поддръжка/i.test(body.slice(0, 800));
    return { bodyHead: body.slice(0, 400), ths, rows, tabs, hasModuleTabs, hasCards, payBtns, title };
  });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);

    // --- Overview (economy) ---
    await gotoFee(page, 'overview');
    let p = await pageProbe(page);
    note('overview title', p.title);
    note('overview module tabs', p.hasModuleTabs, p.tabs);
    note('overview cards', p.hasCards);
    note('overview rows >= 100', p.rows >= 100, { rows: p.rows, ths: p.ths });
    await snapMain(page, 'sf-overview-1440.png');

    // Expand economy nav and check leaf before expenses
    const economyToggle = page
      .locator('[data-workplace-sidebar="true"] button[aria-expanded], aside button[aria-expanded]')
      .filter({ hasText: /Экономика|Economy|Икономика/i });
    if (await economyToggle.count()) {
      const expanded = await economyToggle.first().getAttribute('aria-expanded');
      if (expanded !== 'true') await economyToggle.first().click();
      await page.waitForTimeout(400);
    }
    const sideText = await page.locator('[data-workplace-sidebar="true"], aside').first().innerText();
    const economyBlock = sideText.match(
      /(?:Экономика и управление|Economy and management|Икономика)[\s\S]{0,400}/i,
    );
    const orderOk =
      economyBlock &&
      /Такса[\s\S]{0,80}Расход|Support fee[\s\S]{0,80}Expense|Такса[\s\S]{0,80}Разход/i.test(
        economyBlock[0],
      );
    note('economy nav: такса before expenses', Boolean(orderOk), economyBlock?.[0]?.slice(0, 200) || sideText.slice(0, 200));

    // --- Charges ---
    await gotoFee(page, 'charges');
    p = await pageProbe(page);
    note('charges rows', p.rows > 0, { rows: p.rows, ths: p.ths });
    note(
      'charges has state column',
      p.ths.some((h) => /Состоян|Състоян|State/i.test(h)) ||
        /Начислено|Не начислено|Charged|Not charged/i.test(p.bodyHead),
      p.ths,
    );
    await snapMain(page, 'sf-charges-1440.png');

    // --- Payments (module) ---
    await gotoFee(page, 'payments');
    p = await pageProbe(page);
    note('payments module tabs present', p.hasModuleTabs);
    note('payments rows', p.rows >= 100, { rows: p.rows, ths: p.ths });
    note('payments pay icons', p.payBtns > 0, { payBtns: p.payBtns });
    await snapMain(page, 'sf-payments-1440.png');

    // --- History register ---
    await gotoFee(page, 'history');
    p = await pageProbe(page);
    note('history rows', p.rows >= 100, { rows: p.rows, ths: p.ths });
    note(
      'history last-op column',
      p.ths.some((h) => /Последн|Last|Последна/i.test(h)),
      p.ths,
    );
    await snapMain(page, 'sf-history-1440.png');

    // Open first apartment history shell
    const histRow = page.locator('main table tbody tr').first();
    if (await histRow.count()) {
      await histRow.click();
      await page.waitForTimeout(1500);
      const shellVisible = await page
        .locator('[data-workplace-card-shell], [role="dialog"], aside[data-shell]')
        .first()
        .isVisible()
        .catch(() => false);
      const shellText = await page.evaluate(() => (document.body?.innerText || '').slice(0, 1500));
      note(
        'history shell opens',
        shellVisible || /Дата|Date|Тип|Type|Документ|Document/i.test(shellText),
        shellText.slice(0, 180),
      );
      await snapMain(page, 'sf-history-shell-1440.png');
      // close via Escape
      await page.keyboard.press('Escape');
      await page.waitForTimeout(500);
    } else {
      note('history shell opens', false, 'no rows');
    }

    // --- Finance payments-only ---
    await gotoFee(page, 'finance');
    p = await pageProbe(page);
    note('finance no module tabs chrome', !p.hasModuleTabs || p.tabs.length === 0, p.tabs);
    note('finance no overview cards', !p.hasCards);
    note('finance rows', p.rows >= 100, { rows: p.rows, ths: p.ths });
    note('finance pay icons', p.payBtns > 0, { payBtns: p.payBtns });
    await snapMain(page, 'sf-finance-1440.png');

    // Mobile overview
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mpage = await mobile.newPage();
    await login(mpage);
    await gotoFee(mpage, 'overview');
    const mp = await pageProbe(mpage);
    note('mobile overview rows', mp.rows >= 100, { rows: mp.rows });
    await snapMain(mpage, 'sf-overview-390.png');
    await mobile.close();

    // Legacy register alias
    await gotoFee(page, 'register');
    await page.waitForTimeout(800);
    const url = page.url();
    note('legacy register URL still loads', /tab=register|tab=overview/.test(url), url);
    const lp = await pageProbe(page);
    note('legacy register shows overview content', lp.hasCards || lp.rows > 0, { rows: lp.rows });
  } finally {
    await browser.close();
  }

  const outJson = path.join(OUT, 'sf-ux-verify.json');
  fs.writeFileSync(outJson, JSON.stringify(results, null, 2), 'utf8');
  const failed = results.filter((r) => !r.ok);
  console.log(`\nWrote ${outJson}; ${results.length - failed.length}/${results.length} passed`);
  if (failed.length) {
    console.error('FAILED:', failed);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
