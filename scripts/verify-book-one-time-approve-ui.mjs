/**
 * One-time approve + legacy access UI on :3078.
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
  await page.waitForTimeout(1500);

  const listLegacy = await page.getByText(/Доступ сохранён|Access preserved|Достъпът е запазен/i).count();
  const listApprovedFake = await page.evaluate(() => {
    // Apt 1 row should not say Утверждена as formal approve after legacy fix
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const apt1 = rows.find((tr) => /^\s*1\b/.test(tr.innerText) || tr.innerText.includes('Апартамент №1') || /\b1\b.*Секция A|\b1\b.*Section A/i.test(tr.innerText));
    if (!apt1) return { found: false };
    const text = apt1.innerText;
    return {
      found: true,
      text: text.slice(0, 200),
      hasApproved: /Утверждена|Approved|Утвърдена/.test(text) && !/не зафиксир|not recorded|още не/i.test(text),
      hasLegacy: /Доступ сохранён|Access preserved|Достъпът е запазен/.test(text),
    };
  });

  const listShot = path.join(OUT, 'book-legacy-access-list-1440.png');
  await page.screenshot({ path: listShot, fullPage: false });

  // Open apt 1
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    for (const tr of rows) {
      if (/\b1\b/.test(tr.innerText) && /A|А/.test(tr.innerText)) {
        tr.click();
        return;
      }
    }
    rows[0]?.click();
  });
  await page.waitForTimeout(1800);

  const cardLegacyHint =
    (await page.getByText(/Доступ в кабинет сохранён|Cabinet access was preserved|Достъпът до кабинета е запазен/i).count()) >
    0;
  const approveBtn = page.getByRole('button', { name: /Утвердить карточку|Approve card|Утвърди картата/i });
  const hasApproveBtn = (await approveBtn.count()) > 0;
  const hasReApprove = (await page.getByRole('button', { name: /Повторн|Re-approve|повторно утвърд/i }).count()) > 0;
  const hasReset = (await page.getByRole('button', { name: /Сброс.*утвержд|Reset approval/i }).count()) > 0;

  const cardShot = path.join(OUT, 'book-legacy-access-card-1440.png');
  await page.screenshot({ path: cardShot, fullPage: false });

  await page.getByRole('tab', { name: /История|History/i }).click();
  await page.waitForTimeout(800);
  const historyHasFakeApprove =
    (await page.getByText(/property_book_card_approved|Карточка утверждена|Card approved|Картата е утвърдена/i).count()) >
    0;
  const historyShot = path.join(OUT, 'book-legacy-access-history-1440.png');
  await page.screenshot({ path: historyShot, fullPage: false });

  const report = {
    listLegacyBadgeCount: listLegacy,
    listApt1: listApprovedFake,
    cardLegacyHint,
    hasApproveBtn,
    hasReApprove,
    hasReset,
    historyHasFakeApprove,
    shots: { listShot, cardShot, historyShot },
  };
  fs.writeFileSync(path.join(OUT, 'book-one-time-approve-ui-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();

  const ok =
    listLegacy > 0 &&
    listApprovedFake.found &&
    listApprovedFake.hasLegacy &&
    !listApprovedFake.hasApproved &&
    cardLegacyHint &&
    hasApproveBtn &&
    !hasReApprove &&
    !hasReset &&
    !historyHasFakeApprove;
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
