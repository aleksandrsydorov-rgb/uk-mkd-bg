/**
 * Apartment identity audit spot-check on :3078 (no DB writes).
 * Covers duplicate apt numbers + reports filter + registry + cleaning picker.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = process.env.APT_ID_BASE || 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = process.env.E2E_ADMIN_PASSWORD || 'AcceptNotify-3078!';
const OUT = path.resolve('opt/cursor-artifacts/apt-identity-3078');
fs.mkdirSync(OUT, { recursive: true });

const report = [];
function note(name, status, detail) {
  report.push({ name, status, detail });
  console.log(`${status} ${name}`, detail != null ? JSON.stringify(detail).slice(0, 400) : '');
}

async function login(page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(700);
      if (/\/admin/.test(page.url())) {
        await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 30000 });
        return;
      }
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
      await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 60000 });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(1500);
    }
  }
}

async function gotoSection(page, section) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent(section)}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2200);
}

function apt1Hits(texts) {
  return texts
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter((t) => /Апартамент №1\b|Apartment №1\b/i.test(t));
}

async function openCleaningNewOrder(page) {
  await gotoSection(page, 'уборка');
  const tab = page.getByRole('tab', { name: /Новый заказ|New order|Нова поръчка/i }).first();
  if ((await tab.count()) > 0) {
    await tab.click();
    await page.waitForTimeout(600);
  } else {
    const btn = page.getByText(/Новый заказ|New order|Нова поръчка/i).first();
    if ((await btn.count()) > 0) {
      await btn.click();
      await page.waitForTimeout(600);
    }
  }
}

async function checkComboboxDuplicates(page, shotName) {
  const combo = page.locator('[role="combobox"]').first();
  if ((await combo.count()) === 0) {
    note(shotName, 'FAIL', 'no combobox');
    return;
  }
  await combo.click();
  await page.waitForTimeout(300);
  await combo.fill('1');
  await page.waitForTimeout(500);
  const options = await page.locator('[role="listbox"] [role="option"]').allTextContents();
  const distinct = apt1Hits(options);
  const ok =
    distinct.length >= 3 &&
    distinct.every((o) => /Секция|Section/i.test(o)) &&
    new Set(distinct.map((o) => o.replace(/\s+/g, ' '))).size >= 3;
  note(shotName, ok ? 'PASS' : 'FAIL', { distinct: distinct.slice(0, 8), count: distinct.length });
  await page.screenshot({ path: path.join(OUT, `${shotName}.png`), fullPage: false });

  if (distinct.length > 0) {
    await page.locator('[role="listbox"] [role="option"]').first().click();
    await page.waitForTimeout(400);
    const selected = await combo.inputValue();
    note(`${shotName}-selected`, /Апартамент №1|Apartment №1/i.test(selected) && /Секция|Section/i.test(selected) ? 'PASS' : 'FAIL', selected);
  }
}

async function checkRegistry(page, shotName) {
  await gotoSection(page, 'квартиры');
  await page.waitForTimeout(800);
  const body = await page.locator('main').innerText();
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  const uniq = [...new Set(apt1Hits(lines).map((l) => l.slice(0, 40)))];
  const ok = uniq.length >= 3 && uniq.every((l) => /Секция|Section/i.test(l));
  note(shotName, ok ? 'PASS' : 'FAIL', { uniq });
  await page.screenshot({ path: path.join(OUT, `${shotName}.png`), fullPage: false });
}

async function checkReportsFilter(page, shotName) {
  await gotoSection(page, 'отчётность');
  await page.waitForTimeout(1200);
  // Stay inside main content — click report nav item that shows apartment filter.
  const main = page.locator('main');
  const navBtn = main
    .getByRole('button', { name: /По квартирам|By apartment|По апартаменти|Задолженность|Debt|Такса|Support fee/i })
    .first();
  if ((await navBtn.count()) > 0) {
    await navBtn.click();
    await page.waitForTimeout(900);
  }
  const selects = main.locator('select');
  const n = await selects.count();
  let aptSelect = null;
  for (let i = 0; i < n; i++) {
    const el = selects.nth(i);
    const texts = await el.locator('option').allTextContents();
    if (texts.some((t) => /Апартамент №|Apartment №/i.test(t))) {
      aptSelect = el;
      break;
    }
  }
  if (!aptSelect) {
    note(shotName, 'SKIP', 'apt filter select not found');
    await page.screenshot({ path: path.join(OUT, `${shotName}.png`), fullPage: false });
    return;
  }
  const opts = await aptSelect.locator('option').allTextContents();
  const hits = apt1Hits(opts);
  const ok = hits.length >= 2 && hits.every((o) => /Секция|Section/i.test(o));
  note(shotName, ok ? 'PASS' : 'FAIL', { hits: hits.slice(0, 6), sample: opts.slice(0, 5) });
  await page.screenshot({ path: path.join(OUT, `${shotName}.png`), fullPage: false });
}

async function checkPropertyBook(page, shotName) {
  await gotoSection(page, 'книга');
  await page.waitForTimeout(1200);
  const body = await page.locator('main').innerText();
  const lines = body.split('\n').map((l) => l.trim()).filter(Boolean);
  const uniq = [...new Set(apt1Hits(lines).map((l) => l.slice(0, 48)))];
  const ok = uniq.length >= 2 && uniq.every((l) => /Секция|Section|Апартамент №1/i.test(l));
  note(shotName, ok ? 'PASS' : uniq.length === 0 ? 'SKIP' : 'FAIL', { uniq });
  await page.screenshot({ path: path.join(OUT, `${shotName}.png`), fullPage: false });
}

async function runViewport(viewport, prefix) {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await login(page);

    await openCleaningNewOrder(page);
    await checkComboboxDuplicates(page, `${prefix}-cleaning-new-order`);

    await checkRegistry(page, `${prefix}-apartments-registry`);
    await checkReportsFilter(page, `${prefix}-reports-apt-filter`);
    await checkPropertyBook(page, `${prefix}-property-book`);
  } finally {
    await browser.close();
  }
}

async function main() {
  await runViewport({ width: 1440, height: 900 }, 'desktop-1440');
  await runViewport({ width: 390, height: 844 }, 'mobile-390');
  const outFile = path.join(OUT, 'verify-report.json');
  fs.writeFileSync(
    outFile,
    JSON.stringify({ at: new Date().toISOString(), report }, null, 2),
    'utf8',
  );
  console.log('wrote', outFile);
  const failed = report.filter((r) => r.status === 'FAIL');
  if (failed.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
