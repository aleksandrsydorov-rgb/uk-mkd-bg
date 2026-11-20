import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(700);
  if (/\/admin/.test(page.url())) return;
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('книга')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    for (const tr of rows) {
      if (/\b2\b/.test(tr.innerText)) {
        tr.click();
        return;
      }
    }
    rows[0]?.click();
  });
  await page.waitForTimeout(1500);

  const edit =
    page.getByRole('button', { name: /Редактировать|Edit|Редактиране/i }).first();
  if (await edit.count()) {
    await edit.click();
  } else {
    await page
      .locator('button[aria-label*="Редакт"], button[aria-label*="Edit"], button[title*="Редакт"], button[title*="Edit"]')
      .first()
      .click({ force: true });
  }
  await page.waitForTimeout(700);

  const purposeOptions = await page.evaluate(() => {
    const sels = [...document.querySelectorAll('select')];
    for (const s of sels) {
      const opts = [...s.options].map((o) => ({ value: o.value, text: (o.textContent || '').trim() }));
      if (opts.some((o) => o.value === 'Жилое' || /Жилое|Residential|Жилищно/.test(o.text))) {
        return { value: s.value, opts };
      }
    }
    return null;
  });

  const hintOk = (await page.getByText(/Апартамент — номер|Apartment — number|Апартамент — номер/i).count()) > 0;
  const rawKeyVisible =
    (await page.getByText('propertyIdentity_format_hint', { exact: false }).count()) > 0;

  const shot = path.join(OUT, 'book-purpose-select-hint-1440.png');
  await page.screenshot({ path: shot, fullPage: false });

  const report = {
    shot,
    hintOk,
    rawKeyVisible,
    purposeOptions,
  };
  fs.writeFileSync(path.join(OUT, 'book-purpose-select-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  if (!purposeOptions || rawKeyVisible) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
