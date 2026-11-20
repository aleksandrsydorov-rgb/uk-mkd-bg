/**
 * Screenshot: Characteristics tab empty ideal field calm warning on :3078.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);
const shot = path.join(OUT, `book-ideal-empty-warn-${sha}.png`);

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(600);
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
  await page.waitForTimeout(1000);
  await page.evaluate((apt) => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => {
      const t = tr.innerText || '';
      return (
        (t.includes(`№${apt}`) || t.includes(`№ ${apt}`) || new RegExp(`^\\s*${apt}\\b`).test(t)) &&
        /A\s*\/\s*1|A \/ 1/.test(t)
      );
    });
    (hit || rows[0])?.click();
  }, n);
  await page.waitForTimeout(1800);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);

  // Apt 1 historically has incomplete ideal / share demo data
  await openApt(page, 1);

  const editBtn = page.locator('button[aria-label*="Редакт"], button[aria-label*="Edit"]').first();
  if (await editBtn.count()) await editBtn.click();
  await page.waitForTimeout(500);

  await page.getByRole('tab', { name: /Характеристики|Characteristics|Характеристики/i }).click();
  await page.waitForTimeout(600);

  // Clear ideal if present (UI only — do not save)
  const ideal = page.locator('[data-book-field="ideal_parts_percent"]');
  if (await ideal.count()) {
    await ideal.fill('');
    await page.waitForTimeout(300);
  }

  const body = await page.locator('body').innerText();
  const warnOk = /Вес голоса не определён|Vote weight is undefined|Теглото на гласа не е определено/.test(
    body,
  );
  const noZeroFill = !/идеальн[^\n]{0,40}\b0\s*%|ideal[^\n]{0,40}\b0\s*%/i.test(
    (await ideal.inputValue().catch(() => '')) || '',
  );
  const idealVal = await ideal.inputValue().catch(() => 'missing');
  const apartmentBadge = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    const apt = tabs.find((t) => /Характеристики|Characteristics/.test(t.textContent || ''));
    const badge = apt?.querySelector('span.rounded-full, span[class*="amber"]');
    return (badge?.textContent || '').trim();
  });

  const panel = page.locator('[data-book-field="ideal_parts_percent"]').locator('xpath=ancestor::label[1]');
  if (await panel.count()) {
    await panel.screenshot({ path: shot });
  } else {
    await page.screenshot({ path: shot, fullPage: false });
  }

  const abs = path.resolve(shot);
  console.log(
    JSON.stringify(
      {
        ok: warnOk && idealVal === '' && noZeroFill,
        warnOk,
        idealVal,
        noZeroFill,
        apartmentBadge,
        screenshot: abs,
        head: sha,
        base: BASE,
      },
      null,
      2,
    ),
  );

  await browser.close();
  if (!warnOk || idealVal !== '') process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
