import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE = process.env.ADMIN_BASE || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const WATER =
  '/admin?section=%D0%B2%D0%BE%D0%B4%D0%B0&tab=overview';
const EL =
  '/admin?section=%D1%8D%D0%BB%D0%B5%D0%BA%D1%82%D1%80%D0%BE%D1%8D%D0%BD%D0%B5%D1%80%D0%B3%D0%B8%D1%8F&tab=overview';

function note(name, ok, detail = '') {
  console.log(`${ok ? 'OK' : 'FAIL'} ${name}${detail ? ` ${detail}` : ''}`);
  return ok;
}

async function login(page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill('admin@e2e.local');
      await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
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

async function probeCards(page) {
  return page.evaluate(() => {
    const grids = [...document.querySelectorAll('div.grid')];
    let row = null;
    for (const g of grids) {
      const kids = [...g.children];
      if (kids.length < 3) continue;
      const texts = kids.map((k) => (k.textContent || '').replace(/\s+/g, ' '));
      const hasMode = texts.some((t) => /режим|mode/i.test(t));
      const hasTariff = texts.some((t) => /тариф|tariff|тарифа/i.test(t));
      const hasBal = texts.some((t) => /баланс|balance|салдо/i.test(t));
      if (hasMode && hasTariff && hasBal) {
        row = kids;
        break;
      }
    }
    if (!row) {
      return {
        found: false,
        gridCount: grids.length,
        bodySnippet: (document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 400),
      };
    }

    function styleOf(el) {
      const cs = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        text: (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 140),
        textAlign: cs.textAlign,
        justify: cs.justifyContent,
        alignItems: cs.alignItems,
        h: Math.round(rect.height),
        nowrap: [...el.querySelectorAll('span, a')].some((n) =>
          getComputedStyle(n).whiteSpace.includes('nowrap'),
        ),
        hasSelect: el.querySelectorAll('select').length > 0,
      };
    }
    return { found: true, mode: styleOf(row[0]), tariff: styleOf(row[1]), balance: styleOf(row[2]) };
  });
}

const browser = await chromium.launch({ headless: true });
let failed = 0;
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await login(page);

for (const [name, pathUrl, shot] of [
  ['water-ru', WATER, 'overview-water-cards-1440.png'],
  ['el-ru', EL, 'overview-el-cards-1440.png'],
]) {
  await page.goto(`${BASE}${pathUrl}`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(2500);
  const info = await probeCards(page);
  const balanceCentered =
    info.balance?.textAlign === 'center' ||
    (info.balance?.justify === 'center' && info.balance?.alignItems === 'center');
  const ok =
    info.found &&
    info.mode.hasSelect &&
    info.tariff.textAlign === 'center' &&
    balanceCentered &&
    info.mode.textAlign !== 'center' &&
    Math.abs((info.tariff?.h ?? 0) - (info.balance?.h ?? 0)) <= 4;
  if (!note(`${name} center`, ok, JSON.stringify(info))) failed += 1;
  await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
}

await page.getByRole('button', { name: 'EN', exact: true }).click().catch(() => {});
await page.waitForTimeout(600);
await page.goto(`${BASE}${EL}`, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(1500);
const en = await probeCards(page);
if (!note('el-en center', en.found && en.tariff?.textAlign === 'center', JSON.stringify(en))) failed += 1;
await page.screenshot({ path: path.join(OUT, 'overview-el-cards-1440-en.png'), fullPage: false });

await page.getByRole('button', { name: 'BG', exact: true }).click().catch(() => {});
await page.waitForTimeout(600);
await page.goto(`${BASE}${WATER}`, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(1500);
const bg = await probeCards(page);
if (!note('water-bg center', bg.found && bg.tariff?.textAlign === 'center', JSON.stringify(bg))) failed += 1;
await page.screenshot({ path: path.join(OUT, 'overview-water-cards-1440-bg.png'), fullPage: false });

const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
await login(mobile);
await mobile.goto(`${BASE}${EL}`, { waitUntil: 'networkidle', timeout: 60000 });
await mobile.waitForTimeout(2000);
const mob = await probeCards(mobile);
if (!note('el-mobile center', mob.found && mob.tariff?.textAlign === 'center', JSON.stringify(mob))) failed += 1;
await mobile.screenshot({ path: path.join(OUT, 'overview-el-cards-390.png'), fullPage: false });
await mobile.goto(`${BASE}${WATER}`, { waitUntil: 'networkidle', timeout: 60000 });
await mobile.waitForTimeout(1500);
await mobile.screenshot({ path: path.join(OUT, 'overview-water-cards-390.png'), fullPage: false });

await browser.close();
console.log('SUMMARY', { failed });
process.exit(failed ? 1 : 0);
