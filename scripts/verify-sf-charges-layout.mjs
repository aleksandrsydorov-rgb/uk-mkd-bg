/**
 * Verify Support Fee charges sum+button grouping and register table (read-only :3078).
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
  await page.waitForTimeout(3500);

  const desk = await page.evaluate(() => {
    const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
    const btn = [...document.querySelectorAll('button')].find((b) =>
      /Начислить за|Charge for|Начисли за/i.test(b.textContent || ''),
    );
    const sumLabel = [...document.querySelectorAll('p,span,div')].find((el) =>
      /^К начислению$|^To charge$|^За начисляване$/i.test((el.textContent || '').trim()),
    );
    const sumEl = sumLabel?.parentElement?.querySelector('.tabular-nums, [class*="tabular"]');
    let gapOk = false;
    let groupRight = false;
    if (btn && sumEl) {
      const br = btn.getBoundingClientRect();
      const sr = sumEl.getBoundingClientRect();
      const gap = Math.round(br.left - sr.right);
      gapOk = gap >= 16 && gap <= 40;
      const panel = btn.closest('[class*="rounded"]');
      if (panel) {
        const pr = panel.getBoundingClientRect();
        groupRight = br.right > pr.left + pr.width * 0.55;
      }
    }
    const confirmVisible = /Проверка и подтверждение перед начислением/.test(body);
    const confirmTitle = btn ? (btn.getAttribute('title') || '').includes('подтверждение') || (btn.getAttribute('title') || '').toLowerCase().includes('confirmation') : false;
    const previewRepeat = (body.match(/Предпросмотр по текущему тарифу/g) || []).length;
    const tableNote = /предварительный расчёт|preliminary estimate|предварителен разчёт/i.test(body);
    const shortApt = /Апартамент №1(?!\s*·)/.test(body) || /Apartment №1(?!\s*·)/.test(body);
    const areaComma = /60,62|60\.62/.test(body);
    const areaRuOk = /60,62/.test(body);
    const noPreviewDebtLine = previewRepeat === 0;
    const table = document.querySelector('main table');
    const tableW = table ? table.getBoundingClientRect().width : 0;
    const mainW = document.querySelector('main')?.getBoundingClientRect().width ?? 0;
    const hScroll = document.documentElement.scrollWidth > window.innerWidth + 2;
    return {
      gapOk,
      gapDetail: btn && sumEl ? String(Math.round(btn.getBoundingClientRect().left - sumEl.getBoundingClientRect().right)) : 'n/a',
      groupRight,
      confirmNotInBody: !confirmVisible,
      confirmTitle,
      noPreviewDebtLine,
      tableNote,
      shortApt,
      areaRuOk,
      areaComma,
      tableFits: tableW > 0 && tableW <= mainW + 1,
      noPageHScroll: !hScroll,
      amountHeader: /Сумма, €|СУММА, €|Amount, €|AMOUNT, €|Сума, €|СУМА, €/i.test(
        document.querySelector('main table')?.innerText || body,
      ),
      keepNote: /останутся без изменений|remain unchanged|остават без промяна/i.test(body),
    };
  });

  for (const [k, v] of Object.entries(desk)) {
    if (k === 'gapDetail' || k === 'areaComma') continue;
    note(`desktop ${k}`, Boolean(v), k === 'gapOk' ? `gap=${desk.gapDetail}px` : '');
  }
  await page.screenshot({ path: path.join(OUT, 'sf-charges-layout-1440.png'), fullPage: false });

  await page.locator('main').getByRole('button', { name: /^EN$/i }).click();
  await page.waitForTimeout(600);
  note(
    'EN confirm tooltip',
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((b) => /Charge for/i.test(b.textContent || ''));
      return /confirmation/i.test(btn?.getAttribute('title') || '');
    }),
  );
  await page.screenshot({ path: path.join(OUT, 'sf-charges-layout-1440-en.png'), fullPage: false });
  await page.locator('main').getByRole('button', { name: /^RU$/i }).click();

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mp = await mobile.newPage();
  await login(mp);
  await mp.goto(`${BASE}/admin?section=${FEE}&tab=charges`, { waitUntil: 'domcontentloaded' });
  await mp.waitForTimeout(3000);
  const m = await mp.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) =>
      /Начислить за|Charge for|Начисли за/i.test(b.textContent || ''),
    );
    const box = btn?.getBoundingClientRect();
    const hScroll = document.documentElement.scrollWidth > window.innerWidth + 2;
    const cards = document.querySelectorAll('main ul li').length;
    return {
      btnFullish: box ? box.width >= window.innerWidth * 0.7 : false,
      noHScroll: !hScroll,
      mobileCards: cards > 0,
      btnW: box ? Math.round(box.width) : 0,
    };
  });
  note('mobile btn wide', m.btnFullish, `w=${m.btnW}`);
  note('mobile no h-scroll', m.noHScroll);
  note('mobile cards', m.mobileCards);
  await mp.screenshot({ path: path.join(OUT, 'sf-charges-layout-390.png'), fullPage: false });
  await mobile.close();
} finally {
  await browser.close();
}

fs.writeFileSync(path.join(OUT, 'sf-charges-layout-verify.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.error(failed);
  process.exitCode = 1;
}
