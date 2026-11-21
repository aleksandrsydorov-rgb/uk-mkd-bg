/**
 * Book card Characteristics layout — view + edit, 1440/390. No approve/mail.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  if (/\/admin/.test(page.url())) return;
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
}

async function openApt(page, n) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('книга')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
  await page.waitForTimeout(900);
  await page.evaluate((apt) => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => {
      const t = tr.innerText || '';
      return (
        (t.includes(`№${apt}`) || t.includes(`№ ${apt}`) || new RegExp(`^\\s*${apt}\\b`).test(t)) &&
        /A\s*\/\s*1|Секция А|Section A/.test(t)
      );
    });
    (hit || rows[0])?.click();
  }, n);
  await page.waitForTimeout(1600);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await openApt(page, 4);

  await page.getByRole('tab', { name: /Характеристики|Characteristics/i }).click();
  await page.waitForTimeout(500);

  const dialog = page.locator('[role="dialog"]');
  const body = await dialog.innerText();
  const hasGroups =
    /Параметры объекта|Object parameters|Параметри/.test(body) &&
    /Площади и назначение|Areas and purpose|Площи/.test(body);
  const hasIdealLabel = /Идеальные части объекта|Unit ideal parts|Идеални части на обекта/.test(body);
  const hasSource = /Источник идеальных частей|Ideal parts source|Източник на идеални/.test(body);
  const overflowX = await dialog.evaluate((el) => {
    const scroller = el.querySelector('[data-card-scroll], .overflow-auto, .overflow-y-auto') || el;
    return scroller.scrollWidth > scroller.clientWidth + 2;
  });

  // Detect 2-col nested grid still wrapping ideal into side-by-side with area
  const areasCard = dialog.locator('text=Площади и назначение').locator('..').locator('..');
  const rowCount = await dialog.locator('.border-b.border-border').count();

  await page.screenshot({
    path: path.join(OUT, `book-chars-apt4-view-1440-${sha}.png`),
    fullPage: false,
  });

  const editBtn = page
    .locator('button[aria-label*="Редакт"], button[aria-label*="Edit"], button[aria-label*="Edit"]')
    .first();
  if (await editBtn.count()) {
    await editBtn.click();
    await page.waitForTimeout(500);
  }
  await page.screenshot({
    path: path.join(OUT, `book-chars-apt4-edit-1440-${sha}.png`),
    fullPage: false,
  });

  // Cancel edit if possible
  const cancel = page.getByRole('button', { name: /Отмена|Cancel|Отказ/i });
  if (await cancel.count()) await cancel.click().catch(() => {});
  await page.waitForTimeout(400);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await page.getByRole('tab', { name: /Характеристики|Characteristics/i }).click().catch(() => {});
  await page.waitForTimeout(400);
  const mobileOverflow = await dialog.evaluate((el) => el.scrollWidth > el.clientWidth + 4);
  await page.screenshot({
    path: path.join(OUT, `book-chars-apt4-view-390-${sha}.png`),
    fullPage: false,
  });

  // Apt 2 may have empty ideal — open for empty dash check
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApt(page, 2);
  await page.getByRole('tab', { name: /Характеристики|Characteristics/i }).click();
  await page.waitForTimeout(500);
  const body2 = await dialog.innerText();
  const emptyIdealDash =
    /Идеальные части объекта[\s\S]{0,80}—|Unit ideal parts[\s\S]{0,80}—|Идеални части[\s\S]{0,80}—/.test(
      body2,
    ) || body2.includes('—');
  const voteHint = /голоса|vote|глас/i.test(body2);
  await page.screenshot({
    path: path.join(OUT, `book-chars-apt2-empty-ideal-1440-${sha}.png`),
    fullPage: false,
  });

  const report = {
    ok: hasGroups && hasIdealLabel && hasSource && !overflowX && !mobileOverflow && rowCount >= 6,
    hasGroups,
    hasIdealLabel,
    hasSource,
    overflowX,
    mobileOverflow,
    rowCount,
    emptyIdealDash,
    voteHint,
    shots: [
      path.resolve(OUT, `book-chars-apt4-view-1440-${sha}.png`),
      path.resolve(OUT, `book-chars-apt4-edit-1440-${sha}.png`),
      path.resolve(OUT, `book-chars-apt4-view-390-${sha}.png`),
      path.resolve(OUT, `book-chars-apt2-empty-ideal-1440-${sha}.png`),
    ],
    head: sha,
  };
  fs.writeFileSync(
    path.join(OUT, 'book-characteristics-layout-report.json'),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
