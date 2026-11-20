/**
 * Book approve inline UX — counters, compact bar, field hints on :3078.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();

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

  // --- Incomplete apt 2 ---
  await openApt(page, 2);
  // Ensure edit mode like mockup
  const editBtn = page.locator('button[aria-label*="Редакт"], button[aria-label*="Edit"]').first();
  if (await editBtn.count()) await editBtn.click();
  await page.waitForTimeout(700);
  await page.getByRole('tab', { name: /Собственники|Owners|Собственици/i }).click();
  await page.waitForTimeout(700);

  const body2 = await page.locator('body').innerText();
  const noBigBlock = !/Для утверждения заполните|Fill in for approval|За утвърждаване попълнете/.test(
    body2,
  );
  const compactBar = /До утверждения:\s*\d+\s*пол|Before approval:\s*\d+\s*field|До утвърждаване:\s*\d+\s*пол/.test(
    body2,
  );
  const jumpLink = /К первому полю|To first field|Към първото поле/.test(body2);
  const noRawKey = !/shares_must_sum_100|ownership_type_required|entity_kind_required/.test(body2);
  const ownersTabBadge = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    const owners = tabs.find((t) => /Собственники|Owners|Собственици/.test(t.textContent || ''));
    const badge = owners?.querySelector('span.rounded-full, span[class*="amber"]');
    return {
      text: (owners?.textContent || '').replace(/\s+/g, ' ').trim(),
      badgeText: (badge?.textContent || '').trim(),
    };
  });
  const historyNoBadge = await page.evaluate(() => {
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    const hist = tabs.find((t) => /История|History/.test(t.textContent || ''));
    const badge = hist?.querySelector('span.rounded-full');
    return !badge || !(badge.textContent || '').trim();
  });
  const shareDash = /—\s*\/\s*100%|–\s*\/\s*100%/.test(body2);
  const fillSharesHint = /Заполните доли собственников|Fill in owner shares|Попълнете дяловете/.test(
    body2,
  );

  const shotEdit = path.join(OUT, 'book-approve-inline-owners-edit-1440.png');
  await page.screenshot({ path: shotEdit, fullPage: false });

  // Jump to first field
  await page.getByRole('button', { name: /К первому полю|To first field|Към първото поле/i }).click();
  await page.waitForTimeout(800);
  const focusedOk = await page.evaluate(() => {
    const el = document.activeElement;
    return Boolean(el && el.getAttribute?.('data-book-field'));
  });

  // Mobile 390
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  const shotMobile = path.join(OUT, 'book-approve-inline-owners-390.png');
  await page.screenshot({ path: shotMobile, fullPage: false });
  const mobileTabsOk = await page.evaluate(() => {
    const tablist = document.querySelector('[role="tablist"]');
    if (!tablist) return false;
    const r = tablist.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.right <= window.innerWidth + 2;
  });

  // --- Apt with fewer issues / ready-ish (apt1 may still have share sum) ---
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApt(page, 1);
  await page.waitForTimeout(1000);
  const body1 = await page.locator('body').innerText();
  const legacyOk = /Доступ сохранён|Access preserved|Достъпът е запазен/.test(body1);
  const noBig1 = !/Для утверждения заполните/.test(body1);
  const shot1 = path.join(OUT, 'book-approve-inline-apt1-legacy-1440.png');
  await page.screenshot({ path: shot1, fullPage: false });

  const report = {
    sha,
    incompleteApt2: {
      noBigBlock,
      compactBar,
      jumpLink,
      noRawKey,
      ownersTabBadge,
      historyNoBadge,
      shareDash,
      fillSharesHint,
      focusedOk,
      mobileTabsOk,
    },
    apt1Legacy: { legacyOk, noBig1 },
    shots: { shotEdit, shotMobile, shot1 },
  };
  fs.writeFileSync(path.join(OUT, 'book-approve-inline-ux-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();

  const ok =
    noBigBlock &&
    compactBar &&
    jumpLink &&
    noRawKey &&
    Number(ownersTabBadge.badgeText) >= 1 &&
    historyNoBadge &&
    shareDash &&
    fillSharesHint &&
    focusedOk &&
    mobileTabsOk &&
    legacyOk &&
    noBig1;
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
