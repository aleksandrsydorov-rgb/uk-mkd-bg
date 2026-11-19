/**
 * Verify «Капитальный ремонт» dual-entry UX on :3078 (read-only).
 * Screenshots: overview, charges, payments, history (+shell), finance, mobile.
 * Does NOT run charge/payment RPCs.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const SECTION = encodeURIComponent('капремонт');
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

async function gotoCapital(page, tab) {
  await page.goto(`${BASE}/admin?section=${SECTION}&tab=${tab}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(3200);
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
      /Обзор|Overview|Преглед/i.test(body.slice(0, 2500)) &&
      /Начисл|Charge/i.test(body.slice(0, 2500)) &&
      /Оплат|Payment|Плащ/i.test(body.slice(0, 2500)) &&
      /История|History/i.test(body.slice(0, 2500));
    const hasCards =
      (/тариф|rate|ставк/i.test(body.slice(0, 2800)) &&
        /Начислено за|Charged for|Начислени за/i.test(body.slice(0, 2800))) ||
      /Долг комплекса|Complex debt|Дълг на комплекса/i.test(body.slice(0, 2800));
    const payBtns = [...document.querySelectorAll('main button[aria-label]')].filter((b) =>
      /оплат|payment|плащ/i.test(b.getAttribute('aria-label') || ''),
    ).length;
    const title = /Капитальн|Capital repair|Основен ремонт/i.test(body.slice(0, 900));
    const dupTitle =
      (body.match(/Капитальный ремонт|Capital repair|Основен ремонт/gi) || []).length >= 3 &&
      /Капитальный ремонт[\s\S]{0,40}Капитальный ремонт/i.test(body.slice(0, 1200));
    return { bodyHead: body.slice(0, 500), ths, rows, tabs, hasModuleTabs, hasCards, payBtns, title, dupTitle };
  });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);

    await gotoCapital(page, 'overview');
    let p = await pageProbe(page);
    note('overview title', p.title);
    note('overview module tabs', p.hasModuleTabs, p.tabs);
    note('overview cards', p.hasCards);
    note('overview no dup page title', !p.dupTitle);
    note('overview rows >= 100', p.rows >= 100, { rows: p.rows, ths: p.ths });
    await snapMain(page, 'capital-overview-1440.png');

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
      /(?:Экономика и управление|Economy and management|Икономика)[\s\S]{0,500}/i,
    );
    const orderOk =
      economyBlock &&
      /Такса[\s\S]{0,80}Капитальн|Support fee[\s\S]{0,80}Capital|Такса[\s\S]{0,80}Основен/i.test(
        economyBlock[0],
      );
    note(
      'economy nav: capital after support fee',
      Boolean(orderOk),
      economyBlock?.[0]?.slice(0, 240) || sideText.slice(0, 240),
    );

    await gotoCapital(page, 'charges');
    p = await pageProbe(page);
    note('charges rows', p.rows > 0, { rows: p.rows, ths: p.ths });
    note(
      'charges has state column',
      p.ths.some((h) => /Состоян|Състоян|State/i.test(h)),
      p.ths,
    );
    const chargesBody = await page.locator('main').innerText();
    note(
      'charges compact action',
      /Начислить всем|Charge everyone|Начисли на всички/i.test(chargesBody) ||
        /К начислению|To charge|За начисляване/i.test(chargesBody),
      chargesBody.slice(0, 280).replace(/\s+/g, ' '),
    );
    await snapMain(page, 'capital-charges-1440.png');

    await gotoCapital(page, 'payments');
    p = await pageProbe(page);
    note('payments module tabs present', p.hasModuleTabs);
    note('payments rows', p.rows >= 100, { rows: p.rows, ths: p.ths });
    note('payments pay icons', p.payBtns > 0, { payBtns: p.payBtns });
    await snapMain(page, 'capital-payments-1440.png');

    await gotoCapital(page, 'history');
    p = await pageProbe(page);
    note('history rows', p.rows >= 100, { rows: p.rows, ths: p.ths });
    note(
      'history last-op column',
      p.ths.some((h) => /Последн|Last|Последна/i.test(h)),
      p.ths,
    );
    await snapMain(page, 'capital-history-1440.png');

    const histRows = page.locator('main table tbody tr');
    const histCount = await histRows.count();
    let opened = false;
    for (let i = 0; i < Math.min(histCount, 40); i++) {
      const text = (await histRows.nth(i).innerText()).replace(/\s+/g, ' ');
      if (/—\s*$/.test(text) && !/\d{2}\.\d{2}\.\d{4}|\d{4}-\d{2}-\d{2}/.test(text)) continue;
      await histRows.nth(i).click();
      await page.waitForTimeout(2200);
      opened = true;
      break;
    }
    if (!opened && histCount > 0) {
      await histRows.first().click();
      await page.waitForTimeout(2200);
      opened = true;
    }
    if (opened) {
      const shell = page.locator('[data-workplace-card-shell="true"], [role="dialog"]').first();
      const shellVisible = await shell.isVisible().catch(() => false);
      note('history shell opens', shellVisible);
      if (shellVisible) {
        await page
          .waitForFunction(() => {
            const root =
              document.querySelector('[data-workplace-card-shell="true"]') ||
              document.querySelector('[role="dialog"]');
            if (!root) return false;
            const text = root.textContent || '';
            return (
              /Документ|Document/i.test(text) ||
              /Операций по фильтру нет|No operations match|Няма операции/i.test(text) ||
              root.querySelectorAll('table tbody tr').length > 0
            );
          }, { timeout: 10000 })
          .catch(() => null);
        await snapMain(page, 'capital-history-shell-1440.png');
        const shellText = await shell.innerText().catch(() => '');
        const shellThs = await shell.locator('table thead th').allTextContents().catch(() => []);
        note(
          'history shell has document col',
          shellThs.some((h) => /Документ|Document/i.test(h)) ||
            /Документ|Document/i.test(shellText) ||
            /Операций по фильтру нет|No operations match|Няма операции/i.test(shellText),
          { ths: shellThs, head: shellText.slice(0, 400) },
        );
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      }
    } else {
      note('history shell opens', false, 'no rows');
      note('history shell has document col', false, 'no rows');
    }

    await gotoCapital(page, 'finance');
    p = await pageProbe(page);
    note('finance no module tabs chrome', !p.hasModuleTabs, p.tabs);
    note('finance no overview cards', !p.hasCards);
    note('finance rows', p.rows >= 100, { rows: p.rows, ths: p.ths });
    note('finance pay icons', p.payBtns > 0, { payBtns: p.payBtns });
    await snapMain(page, 'capital-finance-1440.png');

    await page.setViewportSize({ width: 390, height: 844 });
    await gotoCapital(page, 'overview');
    p = await pageProbe(page);
    note('mobile overview loads', p.title || p.rows > 0, { rows: p.rows });
    await snapMain(page, 'capital-overview-390.png');
    await gotoCapital(page, 'charges');
    await snapMain(page, 'capital-charges-390.png');
    await gotoCapital(page, 'payments');
    await snapMain(page, 'capital-payments-390.png');
    await gotoCapital(page, 'history');
    await snapMain(page, 'capital-history-390.png');

    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoCapital(page, 'overview');
    const enBtn = page.locator('button, a').filter({ hasText: /^EN$/i }).first();
    if (await enBtn.count()) {
      await enBtn.click();
      await page.waitForTimeout(1200);
      await snapMain(page, 'capital-overview-1440-en.png');
    }
    const bgBtn = page.locator('button, a').filter({ hasText: /^BG$/i }).first();
    if (await bgBtn.count()) {
      await bgBtn.click();
      await page.waitForTimeout(1200);
      await snapMain(page, 'capital-overview-1440-bg.png');
    }
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(OUT, 'capital-ux-verify.json'), JSON.stringify(results, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.error('FAILED', failed);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
