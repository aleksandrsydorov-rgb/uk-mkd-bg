/**
 * Verify compact Support Fee charges panel on :3078 (read-only).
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
    const card = [...document.querySelectorAll('main [class*="rounded"]')].find((el) =>
      /Расчётный год|Billing year|Разчётна година/i.test(el.textContent || ''),
    );
    const h = card ? Math.round(card.getBoundingClientRect().height) : null;
    return {
      billingYear: /Расчётный год|Billing year|Разчётна година/i.test(body),
      tariff: /Тариф|Tariff|Тарифа/i.test(body),
      terms: /Условия оплаты|Payment terms|Условия за плащане/i.test(body),
      conditionsBtn: /Условия начисления|Charge conditions|Условия за начисление/i.test(body),
      checkResult: /Результат проверки|Check result|Резултат от проверката/i.test(body),
      toCharge: /К начислению|To charge|За начисляване/i.test(body),
      confirmBefore: /Проверка и подтверждение перед|Review and confirmation before|Проверка и потвърждение преди/i.test(
        body,
      ),
      keep: /останутся без изменений|remain unchanged|остават без промяна/i.test(body),
      noTallTitle: !/Начисления за год[\s\S]{0,40}Год/i.test(body.slice(0, 800)),
      noEarlyWord: !/Досрочная оплата/i.test(body),
      discountOrStandard:
        /Оплата со скидкой|Payment with a .+% discount|Плащане с .+% отстъпка|стандартн|Standard tariff|стандартна тариф/i.test(
          body,
        ),
      heightOk: h != null && h >= 180 && h <= 360,
      height: h,
    };
  });
  for (const [k, v] of Object.entries(desk)) {
    if (k === 'height') continue;
    note(`desktop ${k}`, Boolean(v), k === 'heightOk' ? `h=${desk.height}` : '');
  }
  await page.screenshot({ path: path.join(OUT, 'sf-charges-compact-1440.png'), fullPage: false });

  await page.locator('main').getByRole('button', { name: /^EN$/i }).click();
  await page.waitForTimeout(700);
  note(
    'EN discount wording',
    await page.evaluate(() =>
      /Payment with a \d+% discount until|No discount-payment|Standard tariff/i.test(
        document.body.innerText,
      ),
    ),
  );
  await page.screenshot({ path: path.join(OUT, 'sf-charges-compact-1440-en.png'), fullPage: false });

  await page.locator('main').getByRole('button', { name: /^BG$/i }).click();
  await page.waitForTimeout(700);
  note(
    'BG discount wording',
    await page.evaluate(() =>
      /Плащане с \d+% отстъпка до|Няма зададен срок|стандартна тариф/i.test(document.body.innerText),
    ),
  );
  await page.screenshot({ path: path.join(OUT, 'sf-charges-compact-1440-bg.png'), fullPage: false });
  await page.locator('main').getByRole('button', { name: /^RU$/i }).click();

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mp = await mobile.newPage();
  await login(mp);
  await mp.goto(`${BASE}/admin?section=${FEE}&tab=charges`, { waitUntil: 'domcontentloaded' });
  await mp.waitForTimeout(3000);
  const btn = mp.getByRole('button', { name: /Начислить за|Charge for|Начисли за/i }).first();
  const box = (await btn.count()) ? await btn.boundingBox() : null;
  note('mobile button present', Boolean(box), box ? JSON.stringify(box) : '');
  const hScroll = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
  note('mobile no h-scroll', !hScroll);
  await mp.screenshot({ path: path.join(OUT, 'sf-charges-compact-390.png'), fullPage: false });
  await mobile.close();
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(OUT, 'sf-charges-compact-verify.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.error(failed);
  process.exitCode = 1;
}
