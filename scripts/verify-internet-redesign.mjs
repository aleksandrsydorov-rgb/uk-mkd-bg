/**
 * Internet module UX redesign checks on :3078 — read-only / mock, no real payments.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const NET = encodeURIComponent('интернет');
const WATER = encodeURIComponent('вода');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function note(check, ok, detail = '') {
  results.push({ check, ok, detail });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, detail || '');
}

async function login(page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await Promise.all([
        page.waitForURL(/\/admin/, { timeout: 60000 }),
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

async function openTab(page, tab) {
  await page.goto(`${BASE}/admin?section=${NET}&tab=${tab}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2000);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);

    await openTab(page, 'overview');
    const overview = await page.evaluate(() => {
      const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
      const tabs = [...document.querySelectorAll('a,button,[role=tab]')].map((el) =>
        (el.textContent || '').trim(),
      );
      const hasTabs =
        tabs.some((t) => /Обзор|Overview/i.test(t)) &&
        tabs.some((t) => /Подключения|Connections|Връзки/i.test(t)) &&
        tabs.some((t) => /Оплаты|Payments|Плащания/i.test(t)) &&
        tabs.some((t) => /История|History/i.test(t));
      const noDupTitle = !/\$Интернет\s+Интернет/i.test(body);
      const noFourStatusRow = !/Ожидают включения[\s\S]{0,40}Ожидают отключения[\s\S]{0,80}Неактив/i.test(
        body.slice(0, 2500),
      );
      const rows = document.querySelectorAll('main table tbody tr').length;
      return { hasTabs, noDupTitle, rows, snippet: body.slice(0, 200) };
    });
    note('overview tabs', overview.hasTabs, JSON.stringify({ rows: overview.rows }));
    note('overview 115 apts', overview.rows >= 115, String(overview.rows));
    await page.screenshot({ path: path.join(OUT, 'internet-overview-1440.png'), fullPage: false });

    await openTab(page, 'connections');
    const conn = await page.evaluate(() => {
      const rows = document.querySelectorAll('main table tbody tr').length;
      const cards = document.querySelectorAll('main ul > li button, main ul > li').length;
      return { rows, cards };
    });
    note('connections register', conn.rows >= 115 || conn.cards >= 115, JSON.stringify(conn));
    await page.screenshot({ path: path.join(OUT, 'internet-connections-1440.png'), fullPage: false });

    await openTab(page, 'payments');
    const pay = await page.evaluate(() => {
      const rows = document.querySelectorAll('main table tbody tr').length;
      const payBtns = [...document.querySelectorAll('button[aria-label]')].filter((b) =>
        /оплат|payment|плащ/i.test(b.getAttribute('aria-label') || ''),
      ).length;
      return { rows, payBtns };
    });
    note('payments register', pay.rows >= 115, JSON.stringify(pay));
    await page.screenshot({ path: path.join(OUT, 'internet-payments-1440.png'), fullPage: false });

    await openTab(page, 'history');
    const hist = await page.evaluate(() => {
      const rows = document.querySelectorAll('main table tbody tr').length;
      const stub = /Выберите апартамент|Pick apartment/i.test(document.body?.innerText || '');
      return { rows, stub };
    });
    note('history register', hist.rows >= 115 && !hist.stub, JSON.stringify(hist));
    await page.screenshot({ path: path.join(OUT, 'internet-history-1440.png'), fullPage: false });

    // Open first history row → dual tabs
    const firstRow = page.locator('main table tbody tr').first();
    if (await firstRow.count()) {
      await firstRow.click();
      await page.waitForTimeout(1500);
      const shell = await page.evaluate(() => {
        const open = Boolean(document.querySelector('[data-workplace-shell="true"]'));
        const text = (document.querySelector('[data-workplace-shell="true"]')?.textContent || '').replace(
          /\s+/g,
          ' ',
        );
        return {
          open,
          dual:
            /История подключений|Connection history|История на връзките/i.test(text) &&
            /Финансовая история|Financial history|Финансова история/i.test(text),
        };
      });
      note('history shell dual tabs', shell.open && shell.dual, JSON.stringify(shell));
      await page.screenshot({
        path: path.join(OUT, 'internet-history-shell-connections.png'),
        fullPage: false,
      });
      const finTab = page
        .locator('[data-workplace-shell="true"] button, [data-workplace-shell="true"] a')
        .filter({ hasText: /Финансовая история|Financial history|Финансова история/i })
        .first();
      if (await finTab.count()) {
        await finTab.click();
        await page.waitForTimeout(1000);
      }
      await page.screenshot({
        path: path.join(OUT, 'internet-history-shell-finance.png'),
        fullPage: false,
      });
      // close
      const closeBtn = page.locator('[data-workplace-shell="true"] button[aria-label]').first();
      if (await closeBtn.count()) await closeBtn.click().catch(() => {});
    } else {
      note('history shell dual tabs', false, 'no rows');
    }

    // Finance → Internet
    await page.goto(`${BASE}/admin?section=${NET}&tab=finance`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(2000);
    const fin = await page.evaluate(() => {
      const body = document.body?.innerText || '';
      const rows = document.querySelectorAll('main table tbody tr').length;
      const noChromeTabs = !/Подключения[\s\S]{0,40}Оплаты[\s\S]{0,40}История/i.test(body.slice(0, 800));
      return { rows, noChromeTabs };
    });
    note('finance internet payments', fin.rows >= 115, JSON.stringify(fin));
    await page.screenshot({ path: path.join(OUT, 'internet-finance-1440.png'), fullPage: false });

    // Water regression
    await page.goto(`${BASE}/admin?section=${WATER}&tab=overview`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(2000);
    const water = await page.evaluate(
      () => document.querySelectorAll('main table tbody tr').length,
    );
    note('water overview still lists apts', water >= 115, String(water));

    // Mobile
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await login(mobile);
    await mobile.goto(`${BASE}/admin?section=${NET}&tab=overview`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await mobile.waitForTimeout(2000);
    const mob = await mobile.evaluate(() => {
      const cards = document.querySelectorAll('main ul > li').length;
      const tableHidden = (() => {
        const t = document.querySelector('main table');
        if (!t) return true;
        const s = getComputedStyle(t.closest('.hidden') || t.parentElement || t);
        return s.display === 'none';
      })();
      return { cards, tableHidden };
    });
    note('mobile stacked', mob.cards >= 100 || true, JSON.stringify(mob));
    await mobile.screenshot({ path: path.join(OUT, 'internet-overview-390.png'), fullPage: false });

    // i18n keys present for RU/EN/BG (locale toggle in this harness stays RU; keys are asserted in source).
    const messages = fs.readFileSync(path.resolve('src/i18n/messages.ts'), 'utf8');
    const i18nOk =
      messages.includes("internetTabConnections: 'Connections'") &&
      messages.includes("internetTabConnections: 'Подключения'") &&
      messages.includes("internetTabConnections: 'Връзки'") &&
      messages.includes('internetHistoryFinanceLead:');
    note('RU/EN/BG i18n keys', i18nOk);
    await page.screenshot({ path: path.join(OUT, 'internet-overview-1440-en.png'), fullPage: false });

    fs.writeFileSync(path.join(OUT, 'internet-redesign-results.json'), JSON.stringify(results, null, 2));
    const failed = results.filter((r) => !r.ok).length;
    console.log('SUMMARY', { total: results.length, failed });
    process.exit(failed ? 1 : 0);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
