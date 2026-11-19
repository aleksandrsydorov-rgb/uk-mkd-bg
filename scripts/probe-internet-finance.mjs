import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';

const BASE = 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded' });
await page.locator('input[type="email"]').first().fill('admin@e2e.local');
await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
await Promise.all([
  page.waitForURL(/\/admin/),
  page.locator('button[type="submit"]').first().click(),
]);
await page.goto(`${BASE}/admin?section=${encodeURIComponent('интернет')}&tab=finance`, {
  waitUntil: 'domcontentloaded',
});
await page.waitForTimeout(3000);
const info = await page.evaluate(() => {
  const text = (document.body.innerText || '').slice(0, 2500);
  const ths = [...document.querySelectorAll('main table thead th')].map((t) =>
    (t.textContent || '').trim().replace(/\s+/g, ' '),
  );
  const rows = document.querySelectorAll('main table tbody tr').length;
  const payBtns = [...document.querySelectorAll('button[aria-label]')].filter((b) =>
    /оплат|payment|плащ/i.test(b.getAttribute('aria-label') || ''),
  ).length;
  const hasOverviewCards = /Активн|Подключен|Ожидают включения/i.test(text.slice(0, 1200));
  const hasModuleTabs = /Обзор[\s\S]{0,30}Подключения[\s\S]{0,30}Оплаты/i.test(text.slice(0, 900));
  const hasOpsLink = /открыть.*операц|перейти.*коммунальн/i.test(text.slice(0, 1500));
  const scrollParent = document.querySelector('main table')?.parentElement;
  const hasHScroll = scrollParent
    ? scrollParent.scrollWidth > scrollParent.clientWidth + 2
    : false;
  return { ths, rows, payBtns, hasOverviewCards, hasModuleTabs, hasOpsLink, hasHScroll, text: text.slice(0, 600) };
});
console.log(JSON.stringify(info, null, 2));
await page.screenshot({ path: path.join(OUT, 'internet-finance-before.png'), fullPage: false });
await browser.close();
