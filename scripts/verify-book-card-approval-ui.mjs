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

async function openBook(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('книга')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
  await page.waitForTimeout(1500);
}

async function openFirstPending(page) {
  const clicked = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    for (const tr of rows) {
      const t = tr.innerText.replace(/\s+/g, ' ');
      if (/Требует уточнения|Needs clarification|Изисква уточнение/i.test(t)) {
        tr.click();
        return t.slice(0, 100);
      }
    }
    if (rows[0]) {
      rows[0].click();
      return rows[0].innerText.slice(0, 100);
    }
    return null;
  });
  await page.waitForTimeout(1500);
  return clicked;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const report = { base: BASE, shots: [], notes: [] };

  await login(page);
  await openBook(page);
  const listShot = path.join(OUT, 'book-card-approval-list-1440.png');
  await page.screenshot({ path: listShot, fullPage: false });
  report.shots.push(listShot);

  const row = await openFirstPending(page);
  report.notes.push({ row });

  const checklist = page.getByText(/Для утверждения заполните|Fill in for approval|За утвърждаване/i);
  report.notes.push({ hasChecklist: await checklist.count() });
  const approveBtn = page.getByRole('button', {
    name: /Утвердить карточку|Approve card|Утвърди картата/i,
  });
  report.notes.push({
    hasApprove: await approveBtn.count(),
    approveDisabled: await approveBtn.first().isDisabled().catch(() => null),
  });

  const cardShot = path.join(OUT, 'book-card-approval-pending-1440.png');
  await page.screenshot({ path: cardShot, fullPage: false });
  report.shots.push(cardShot);

  await page.getByRole('tab', { name: /Собственники|Owners|Собственици/i }).first().click();
  await page.waitForTimeout(500);
  const ownersShot = path.join(OUT, 'book-card-approval-owners-1440.png');
  await page.screenshot({ path: ownersShot, fullPage: false });
  report.shots.push(ownersShot);

  const inviteHint = page.getByText(/Сначала утвердите карточку|Approve the card first|Първо утвърдете/i);
  report.notes.push({ inviteAfterApprove: await inviteHint.count() });

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await login(mobile);
  await openBook(mobile);
  await openFirstPending(mobile);
  await mobile.waitForTimeout(800);
  const mobileShot = path.join(OUT, 'book-card-approval-pending-390.png');
  await mobile.screenshot({ path: mobileShot, fullPage: false });
  report.shots.push(mobileShot);

  const jsonPath = path.join(OUT, 'book-card-approval-ui-verify.json');
  fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
