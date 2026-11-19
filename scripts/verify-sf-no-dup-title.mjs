/**
 * Confirm Support Fee has no in-content duplicate title on :3078.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const FEE = encodeURIComponent('такса');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('input[type="email"]', { timeout: 30000 });
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await Promise.all([
    page.waitForURL(/\/admin/, { timeout: 90000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
}

function probe(page) {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    const header = document.querySelector('header, [data-workplace-top]');
    const headerText = (header?.innerText || document.body.innerText || '').slice(0, 400);
    const mainText = (main?.innerText || '').replace(/\s+/g, ' ').trim();
    // Count visible h1/h2 that look like the module title inside main
    const headings = [...(main?.querySelectorAll('h1, h2, [class*="PageHeader"]') ?? [])].map((el) =>
      (el.textContent || '').trim(),
    );
    const dupInMain = headings.some((h) => /Такса поддержки|Support fee|Такса за поддръжка/i.test(h));
    // First meaningful block in main should be tabs or filters, not a second title
    const firstChunk = mainText.slice(0, 180);
    const startsWithTabs = /^(Обзор|Overview|Преглед)/i.test(firstChunk.replace(/^⚠[^\n]*\s*/, ''));
    const startsWithFilters = /Строк:|Rows:|Редове:/i.test(firstChunk);
    const chromeHasTitle = /Такса поддержки|Support fee|Такса за поддръжка/i.test(headerText);
    return { headings, dupInMain, firstChunk, startsWithTabs, startsWithFilters, chromeHasTitle };
  });
}

const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await login(page);

await page.goto(`${BASE}/admin?section=${FEE}&tab=overview`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
const overview = await probe(page);
console.log('overview', JSON.stringify(overview, null, 2));
await page.screenshot({ path: path.join(OUT, 'sf-no-dup-title-overview.png'), fullPage: false });

await page.goto(`${BASE}/admin?section=${FEE}&tab=finance`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2500);
const finance = await probe(page);
console.log('finance', JSON.stringify(finance, null, 2));
await page.screenshot({ path: path.join(OUT, 'sf-no-dup-title-finance.png'), fullPage: false });

await browser.close();

const ok =
  !overview.dupInMain &&
  !finance.dupInMain &&
  (overview.startsWithTabs || overview.startsWithFilters) &&
  (finance.startsWithFilters || finance.startsWithTabs);
if (!ok) {
  console.error('FAIL');
  process.exitCode = 1;
} else {
  console.log('OK no duplicate in-content title');
}
