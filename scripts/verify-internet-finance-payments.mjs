/**
 * Финансы → Интернет payments register parity on :3078 (read-only / mock).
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

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);

    // Prefer Финансы → Интернет via sidebar so dual-entry nav is exercised.
    const financeToggle = page
      .locator('[data-workplace-sidebar="true"] button[aria-expanded], aside button[aria-expanded]')
      .filter({ hasText: /^(Финансы|Finance|Финанси)$/ });
    if (await financeToggle.count()) {
      const expanded = await financeToggle.first().getAttribute('aria-expanded');
      if (expanded !== 'true') await financeToggle.first().click();
      await page.waitForTimeout(300);
    }
    const financeInternet = page
      .locator('[data-workplace-sidebar="true"] button, aside button')
      .filter({ hasText: /^(Интернет|Internet)$/ });
    // Click the Finance-group Internet leaf if visible; else deep-link.
    let clickedFinanceLeaf = false;
    const leafCount = await financeInternet.count();
    for (let i = 0; i < leafCount; i++) {
      const btn = financeInternet.nth(i);
      const inFinance = await btn.evaluate((el) => {
        let n = el.parentElement;
        for (let d = 0; d < 8 && n; d++, n = n.parentElement) {
          const t = (n.textContent || '').slice(0, 80);
          if (/Финансы|Finance|Финанси/.test(t) && /Интернет|Internet/.test(t)) return true;
        }
        return false;
      });
      if (inFinance) {
        await btn.click();
        clickedFinanceLeaf = true;
        break;
      }
    }
    if (!clickedFinanceLeaf) {
      await page.goto(`${BASE}/admin?section=${NET}&tab=finance`, {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      });
    }
    await page.waitForURL(/tab=finance/, { timeout: 15000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await page
      .waitForSelector('main table tbody tr button[aria-label], main ul li button[aria-label]', {
        timeout: 15000,
      })
      .catch(() => {});

    const desk = await page.evaluate(() => {
      const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
      const ths = [...document.querySelectorAll('main table thead th')].map((t) =>
        (t.textContent || '').trim().replace(/\s+/g, ' '),
      );
      const rows = document.querySelectorAll('main table tbody tr').length;
      const payBtns = [...document.querySelectorAll('main button[aria-label]')].filter((b) =>
        /оплат|payment|плащ/i.test(b.getAttribute('aria-label') || ''),
      ).length;
      const hasModuleTabs = /Обзор[\s\S]{0,40}Подключения[\s\S]{0,40}Оплаты[\s\S]{0,40}История/i.test(
        body.slice(0, 1200),
      );
      // Overview-only metric cards (filter option «Ожидают включения» is allowed).
      const hasOverviewCards =
        /Текущий тариф|Current tariff|Текуща тарифа/i.test(body.slice(0, 1800)) ||
        /Баланс интернета|Internet balance|Салдо за интернет/i.test(body.slice(0, 1800)) ||
        /Открыть тариф|Open tariff|Отвори тарифа/i.test(body.slice(0, 1800));
      const table = document.querySelector('main table');
      const shell = table?.closest('div');
      const hScroll = shell ? shell.scrollWidth > shell.clientWidth + 4 : false;
      const financeActive = Boolean(
        document.querySelector(
          '[data-workplace-sidebar="true"] button[aria-current="page"], aside button[aria-current="page"]',
        ),
      );
      return {
        ths,
        rows,
        payBtns,
        hasModuleTabs,
        hasOverviewCards,
        hScroll,
        financeActive,
        snippet: body.slice(0, 400),
      };
    });

    note('finance register rows ≥115', desk.rows >= 115, String(desk.rows));
    note('payment icons present', desk.payBtns >= 50, String(desk.payBtns));
    note('no module tabs chrome', !desk.hasModuleTabs);
    note('no overview connection cards', !desk.hasOverviewCards);
    note('no horizontal scroll desktop', !desk.hScroll);
    note(
      'headers include connection+tariff+amounts',
      /подключ|connection/i.test(desk.ths.join(' ')) &&
        /тариф|tariff/i.test(desk.ths.join(' ')) &&
        /начисл|charged|accrued/i.test(desk.ths.join(' ')),
      desk.ths.join(' | '),
    );

    await page.screenshot({
      path: path.join(OUT, 'internet-finance-payments-1440.png'),
      fullPage: false,
    });

    // Open pay popup for first row — do not submit
    const firstPay = page
      .locator('main table tbody tr')
      .first()
      .locator('button[aria-label]')
      .first();
    if (await firstPay.count()) {
      await firstPay.click();
      await page.waitForTimeout(800);
      const modal = await page.evaluate(() => {
        const text = document.body?.innerText || '';
        return {
          open: /Зарегистрировать оплату|Register payment|Регистриране на плащане/i.test(text),
          internet: /Интернет|Internet/i.test(text.slice(0, 4000)),
        };
      });
      note('pay modal opens for internet', modal.open && modal.internet, JSON.stringify(modal));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    } else {
      note('pay modal opens for internet', false, 'no pay button');
    }

    // Finance nav still active
    const nav = await page.evaluate(() => {
      const side = document.querySelector('[data-workplace-sidebar="true"]') || document.querySelector('aside');
      const active = [...(side?.querySelectorAll('button') || [])]
        .filter((b) => b.getAttribute('aria-current') === 'page')
        .map((b) => (b.textContent || '').trim());
      const financeOpen = [...(side?.querySelectorAll('button[aria-expanded]') || [])].some(
        (b) =>
          /^(Финансы|Finance|Финанси)$/i.test((b.textContent || '').trim()) &&
          b.getAttribute('aria-expanded') === 'true',
      );
      return { active, financeOpen, url: location.href };
    });
    note('finance group expanded', nav.financeOpen, JSON.stringify(nav.active));
    note('url stays tab=finance', /tab=finance/.test(nav.url), nav.url);

    // Water finance regression
    await page.goto(`${BASE}/admin?section=${WATER}&tab=finance`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(2000);
    const waterRows = await page.evaluate(
      () => document.querySelectorAll('main table tbody tr').length,
    );
    note('water finance still lists apts', waterRows >= 115, String(waterRows));

    // Mobile 390
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await login(mobile);
    await mobile.goto(`${BASE}/admin?section=${NET}&tab=finance`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await mobile.waitForTimeout(2500);
    const mob = await mobile.evaluate(() => {
      const cards = document.querySelectorAll('main ul > li').length;
      const tableVisible = (() => {
        const t = document.querySelector('main table');
        if (!t) return false;
        const wrap = t.closest('.hidden') || t.parentElement;
        return getComputedStyle(wrap).display !== 'none';
      })();
      return { cards, tableVisible };
    });
    note('mobile stacked cards', mob.cards >= 50 && !mob.tableVisible, JSON.stringify(mob));
    await mobile.screenshot({
      path: path.join(OUT, 'internet-finance-payments-390.png'),
      fullPage: false,
    });

    // i18n keys for recordPayment exist in all locales
    const messages = fs.readFileSync(path.resolve('src/i18n/messages.ts'), 'utf8');
    note(
      'RU/EN/BG recordPayment',
      messages.includes("recordPayment: 'Зарегистрировать оплату'") &&
        messages.includes("recordPayment: 'Register payment'") &&
        messages.includes("recordPayment: 'Регистриране на плащане'"),
    );

    fs.writeFileSync(
      path.join(OUT, 'internet-finance-payments-verify.json'),
      JSON.stringify(results, null, 2),
    );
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
