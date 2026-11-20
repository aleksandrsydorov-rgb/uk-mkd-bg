import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const EMAIL = process.env.BOOK_ADMIN_EMAIL || 'admin@e2e.local';
const PASS = process.env.BOOK_ADMIN_PASS || 'AcceptNotify-3078!';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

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

async function openBookApt12(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('книга')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
  await page.waitForTimeout(1500);
  // Prefer apartment 12 / A / 1
  const clicked = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    for (const tr of rows) {
      const t = tr.innerText.replace(/\s+/g, ' ');
      if (/\b12\b/.test(t) && /A\s*\/\s*1|A\/1/.test(t)) {
        tr.click();
        return t.slice(0, 80);
      }
    }
    for (const tr of rows) {
      const t = tr.innerText.replace(/\s+/g, ' ');
      if (/\b12\b/.test(t)) {
        tr.click();
        return t.slice(0, 80);
      }
    }
    if (rows[0]) {
      rows[0].click();
      return rows[0].innerText.slice(0, 80);
    }
    return null;
  });
  await page.waitForTimeout(1500);
  return clicked;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const report = { base: BASE, shots: [], notes: [] };

  await login(desktop);
  const row = await openBookApt12(desktop);
  report.notes.push({ row });

  async function openOwnersTab(page) {
    const tab = page.getByRole('tab', { name: /Собственники|Owners|Собственици/i }).first();
    if (await tab.count()) {
      await tab.click();
    } else {
      await page.getByText(/Собственники|Owners|Собственици/i).first().click({ force: true });
    }
    await page.waitForTimeout(700);
  }

  await openOwnersTab(desktop);
  const ownersShot = path.join(OUT, 'ownership-unify-book-owners-1440.png');
  await desktop.screenshot({ path: ownersShot, fullPage: false });
  report.shots.push(ownersShot);

  // Edit mode
  const editBtn = desktop.getByRole('button', { name: /Редактир|Edit|Редакт/i }).first();
  if (await editBtn.isVisible().catch(() => false)) {
    await editBtn.click();
    await desktop.waitForTimeout(500);
  }
  const editShot = path.join(OUT, 'ownership-unify-book-owners-edit-1440.png');
  await desktop.screenshot({ path: editShot, fullPage: false });
  report.shots.push(editShot);

  const changeBtn = desktop.getByRole('button', {
    name: /Изменить email|Change access email|Промяна на email/i,
  }).first();
  const hasChange = await changeBtn.isVisible().catch(() => false);
  report.notes.push({ hasAccessEmailChange: hasChange });
  if (hasChange) {
    await changeBtn.click();
    await desktop.waitForTimeout(500);
    const dlgShot = path.join(OUT, 'ownership-unify-access-email-dialog-1440.png');
    await desktop.screenshot({ path: dlgShot, fullPage: false });
    report.shots.push(dlgShot);
  }

  // Mobile
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await login(mobile);
  await openBookApt12(mobile);
  await openOwnersTab(mobile);
  const mobileShot = path.join(OUT, 'ownership-unify-book-owners-390.png');
  await mobile.screenshot({ path: mobileShot, fullPage: false });
  report.shots.push(mobileShot);

  const en = desktop.getByRole('button', { name: /^EN$/i }).first();
  if (await en.isVisible().catch(() => false)) {
    await en.click();
    await desktop.waitForTimeout(400);
  }
  await openBookApt12(desktop);
  await openOwnersTab(desktop);
  const enShot = path.join(OUT, 'ownership-unify-book-owners-en-1440.png');
  await desktop.screenshot({ path: enShot, fullPage: false });
  report.shots.push(enShot);

  const jsonPath = path.join(OUT, 'ownership-unify-ui-verify.json');
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
