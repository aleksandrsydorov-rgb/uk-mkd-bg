/**
 * Verify Support Fee charges card layout on :3078 (read-only; no charge RPC confirm).
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const FEE = encodeURIComponent('такса');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
function note(check, ok, detail = '') {
  results.push({ check, ok, detail });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, detail);
}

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
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await login(page);
  await page.goto(`${BASE}/admin?section=${FEE}&tab=charges`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3200);

  const desk = await page.evaluate(() => {
    const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
    return {
      title: /Начисления за год|Charges for the year|Начисления за годината/i.test(body),
      conditions: /Условия начисления|Charge conditions|Условия за начисление/i.test(body),
      three: /Тариф[\s\S]{0,80}Условия оплаты|Tariff[\s\S]{0,80}Payment terms/i.test(body),
      stats: /Новых:|New:|Нови:/i.test(body) && /Уже начислено:|Already charged:|Вече начислени:/i.test(body),
      keep: /останутся без изменений|remain unchanged|остават без промяна/i.test(body),
      btn: /Начислить за \d{4} год|Charge for \d{4}|Начисли за \d{4}/i.test(body),
      opens: /Откроется проверка|Opens review|Ще се отвори проверка/i.test(body),
      noRawPct: !/−\s*\d+\s*%\s*\/\s*\+\s*\d+\s*%/.test(body.slice(0, 2500)),
      launchInfo: /внесены при настройке|entered during setup|въведени при настройката/i.test(body),
    };
  });
  for (const [k, v] of Object.entries(desk)) note(`desktop ${k}`, Boolean(v));
  await page.screenshot({ path: path.join(OUT, 'sf-charges-card-1440.png'), fullPage: false });

  // Switch year if select exists
  const yearSelect = page.locator('main select').first();
  if (await yearSelect.count()) {
    const opts = await yearSelect.locator('option').allTextContents();
    note('year options', opts.length >= 2, opts.join(','));
    const current = await yearSelect.inputValue();
    const other = opts.map((o) => o.trim()).find((y) => y !== current);
    if (other) {
      await yearSelect.selectOption(other);
      await page.waitForTimeout(2500);
      await page.screenshot({ path: path.join(OUT, 'sf-charges-card-year-switch.png'), fullPage: false });
      note('year switch screenshot', true);
    }
  }

  // EN
  await page.locator('main').getByRole('button', { name: /^EN$/i }).click();
  await page.waitForTimeout(800);
  const en = await page.evaluate(() => /Charges for the year|Charge for /i.test(document.body.innerText));
  note('EN labels', en);
  await page.screenshot({ path: path.join(OUT, 'sf-charges-card-1440-en.png'), fullPage: false });

  // BG
  await page.locator('main').getByRole('button', { name: /^BG$/i }).click();
  await page.waitForTimeout(800);
  const bg = await page.evaluate(() => /Начисления за годината|Начисли за /i.test(document.body.innerText));
  note('BG labels', bg);
  await page.screenshot({ path: path.join(OUT, 'sf-charges-card-1440-bg.png'), fullPage: false });
  await page.locator('main').getByRole('button', { name: /^RU$/i }).click();

  // Mobile
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mp = await mobile.newPage();
  await login(mp);
  await mp.goto(`${BASE}/admin?section=${FEE}&tab=charges`, { waitUntil: 'domcontentloaded' });
  await mp.waitForTimeout(3000);
  const mBtn = mp.getByRole('button', { name: /Начислить за|Charge for|Начисли за/i }).first();
  const mBox = (await mBtn.count()) ? await mBtn.boundingBox() : null;
  note(
    'mobile charge button fully visible',
    Boolean(mBox && mBox.x >= 0 && mBox.x + mBox.width <= 390 + 1),
    mBox ? JSON.stringify(mBox) : 'missing',
  );
  await mp.screenshot({ path: path.join(OUT, 'sf-charges-card-390.png'), fullPage: false });
  await mobile.close();
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(OUT, 'sf-charges-card-verify.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.error(failed);
  process.exitCode = 1;
}
