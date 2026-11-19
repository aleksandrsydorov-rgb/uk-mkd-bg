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

const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await login(page);
await page.goto(`${BASE}/admin?section=${FEE}&tab=charges`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3200);

const align = await page.evaluate(() => {
  const card = [...document.querySelectorAll('main .rounded-\\[14px\\], main [class*="rounded"]')]
    .find((el) => /Начисления за год|Charges for the year/i.test(el.textContent || ''));
  const tiles = card
    ? [...card.querySelectorAll('.bg-surface-secondary, [class*="surface-secondary"]')].filter(
        (el) => /Тариф|Условия оплаты|К начислению|Tariff|Payment|To charge/i.test(el.textContent || ''),
      )
    : [];
  const rows = tiles.map((tile) => {
    const kids = [...tile.children];
    return kids.map((k) => Math.round(k.getBoundingClientRect().y));
  });
  const same = (i) =>
    rows.length === 3 && Math.abs(rows[0][i] - rows[1][i]) <= 2 && Math.abs(rows[0][i] - rows[2][i]) <= 2;
  return {
    tileCount: tiles.length,
    rows,
    labelAligned: same(0),
    valueAligned: same(1),
    hintAligned: same(2),
    linkAligned: same(3),
  };
});
console.log(JSON.stringify(align, null, 2));
await page.screenshot({ path: path.join(OUT, 'sf-charges-align-1440.png'), fullPage: false });

const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
const mp = await mobile.newPage();
await login(mp);
await mp.goto(`${BASE}/admin?section=${FEE}&tab=charges`, { waitUntil: 'domcontentloaded' });
await mp.waitForTimeout(3000);
await mp.screenshot({ path: path.join(OUT, 'sf-charges-align-390.png'), fullPage: false });
await browser.close();
console.log('screenshots written');
