/**
 * Book card tabs after Ideal-parts tab removal — accept on :3078.
 * Tabs: Characteristics, Owners, History. Ideal fields in Areas group; summary on Owners.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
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
    rows[0]?.click();
  });
  await page.waitForTimeout(1800);

  const tabLabels = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('[role="tablist"] [role="tab"], [role="tab"]')];
    return tabs.map((el) => (el.textContent || '').trim()).filter(Boolean);
  });

  const hasIdealTab = tabLabels.some((l) =>
    /идеальн|ideal parts|идеални части/i.test(l) && !/истор|history/i.test(l),
  );
  const hasChars = tabLabels.some((l) => /характеристик|characteristics/i.test(l));
  const hasOwners = tabLabels.some((l) => /собственник|owners|собствениц/i.test(l));
  const hasHistory = tabLabels.some((l) => /истори|history/i.test(l));

  // Characteristics tab (default)
  const areasVisible =
    (await page.getByText(/Площади и назначение|Areas and purpose|Площи и предназначение/i).count()) > 0;
  const idealFieldVisible =
    (await page.getByText(/Идеальные части объекта|Unit ideal parts|Идеални части на обекта/i).count()) >
    0;
  const sourceVisible =
    (await page.getByText(/Источник идеальных частей|Ideal parts source|Източник на идеални/i).count()) >
    0;

  const charsShot = path.join(OUT, 'book-card-tabs-characteristics-1440.png');
  await page.screenshot({ path: charsShot, fullPage: false });

  // Owners tab
  const ownersTab = page
    .getByRole('tab', { name: /Собственники|Owners|Собственици/i })
    .first();
  await ownersTab.click();
  await page.waitForTimeout(800);
  const summaryVisible =
    (await page.getByText(/Доли и вес голоса|Owner shares and vote weight|Дялове и тегло/i).count()) >
    0;
  const ownersShot = path.join(OUT, 'book-card-tabs-owners-1440.png');
  await page.screenshot({ path: ownersShot, fullPage: false });

  // History tab
  const historyTab = page.getByRole('tab', { name: /История|History/i }).first();
  await historyTab.click();
  await page.waitForTimeout(800);
  const historyShot = path.join(OUT, 'book-card-tabs-history-1440.png');
  await page.screenshot({ path: historyShot, fullPage: false });

  const report = {
    tabLabels,
    hasIdealTab,
    hasChars,
    hasOwners,
    hasHistory,
    areasVisible,
    idealFieldVisible,
    sourceVisible,
    summaryVisible,
    shots: { charsShot, ownersShot, historyShot },
  };
  fs.writeFileSync(path.join(OUT, 'book-card-ideal-tabs-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();

  const ok =
    !hasIdealTab &&
    hasChars &&
    hasOwners &&
    hasHistory &&
    areasVisible &&
    idealFieldVisible &&
    sourceVisible &&
    summaryVisible;
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
