import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const results = [];

function record(id, status, detail) {
  results.push({ id, status, detail });
  console.log(`${status.padEnd(7)} ${id} — ${detail}`);
}

async function login(page) {
  await page.goto('http://127.0.0.1:3078/#resident-login', {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(400);
  if (!/admin/.test(page.url())) {
    await page.locator('input[type=email]').first().fill('admin@e2e.local');
    await page.locator('input[type=password]').first().fill('AcceptNotify-3078!');
    await page.locator('button[type=submit]').first().click();
    await page.waitForFunction(() => /admin/.test(location.href), null, { timeout: 90000 });
  }
}

async function gotoUa(page, tab) {
  await page.goto(
    `http://127.0.0.1:3078/admin?section=${encodeURIComponent('активация')}&uaTab=${tab}`,
    { waitUntil: 'domcontentloaded', timeout: 60000 },
  );
  await page.waitForSelector('table tbody tr', { timeout: 45000 });
  await page.waitForTimeout(600);
}

async function assertOverlay(page, tabLabel) {
  const before = decodeURIComponent(page.url());
  const row = page.locator('table tbody tr').first();
  await row.click();
  await page.waitForTimeout(1200);
  const modal = page.locator('[role="dialog"], [aria-modal="true"]').first();
  await modal.waitFor({ state: 'visible', timeout: 20000 });
  const after = decodeURIComponent(page.url());
  const body = await page.evaluate(() => document.body.innerText || '');
  const stillUa =
    /активация/i.test(after) &&
    !/section=книга/i.test(after) &&
    /Активация пользователей/i.test(body);
  const notBookRegistry =
    !/Книга этажной собственности/i.test(body) || stillUa;
  // Sidebar / section must stay activation
  const sectionOk = after.includes('активация') && !after.includes('книга');
  record(
    `overlay_${tabLabel}`,
    stillUa && sectionOk ? 'PASS' : 'FAIL',
    JSON.stringify({
      sectionOk,
      stillUa,
      notBookRegistry,
      before: before.slice(0, 120),
      after: after.slice(0, 120),
      modal: (await modal.count()) > 0,
    }),
  );
  await page.screenshot({
    path: path.join(OUT, `ua-book-overlay-${tabLabel}.png`),
    fullPage: false,
  });

  // Close and assert same URL + filters remain
  const closeBtn = page
    .locator('[role="dialog"] button, [aria-modal="true"] button')
    .filter({ hasText: /^×$|^✕$|Закрыть|Close|Затвори/i })
    .first();
  if ((await closeBtn.count()) > 0) {
    await closeBtn.click();
  } else {
    await page.keyboard.press('Escape');
  }
  await page.waitForTimeout(700);
  const afterClose = decodeURIComponent(page.url());
  const modalGone = (await page.locator('[role="dialog"], [aria-modal="true"]').count()) === 0;
  record(
    `close_${tabLabel}`,
    modalGone && afterClose.includes('активация') && afterClose.includes(`uaTab=${tabLabel === 'activation' ? 'activation' : 'deactivation'}`)
      ? 'PASS'
      : 'FAIL',
    JSON.stringify({ modalGone, afterClose: afterClose.slice(0, 160) }),
  );
}

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await login(page);

await gotoUa(page, 'activation');
// Capture search/filters in URL before overlay
const qBefore = new URL(page.url()).searchParams.get('uaQ') ?? '';
await assertOverlay(page, 'activation');

// Invite button must not open card
await gotoUa(page, 'activation');
const inviteBtn = page
  .locator('table tbody button')
  .filter({ hasText: /Пригласить|Invite|Покани/i })
  .first();
if ((await inviteBtn.count()) > 0) {
  await inviteBtn.click();
  await page.waitForTimeout(500);
  const opened = (await page.locator('[role="dialog"], [aria-modal="true"]').count()) > 0;
  const url = decodeURIComponent(page.url());
  // Confirm dialog from invite is OK; Book workplace card would also be a dialog — distinguish by title/body
  const isBookCard = await page.evaluate(() => {
    const text = document.body.innerText || '';
    return /Характеристики|Собственники|Идеални части|Characteristics|Owners/i.test(text)
      && document.querySelectorAll('[role="dialog"], [aria-modal="true"]').length > 0
      && /Книга|Book card|Апартамент/i.test(text);
  });
  record(
    'invite_no_card',
    !isBookCard && url.includes('активация') ? 'PASS' : 'FAIL',
    `openedDialog=${opened} isBookCard=${isBookCard}`,
  );
  if (opened) await page.keyboard.press('Escape');
} else {
  record('invite_no_card', 'BLOCKED', 'no invite button');
}

await gotoUa(page, 'deactivation');
await assertOverlay(page, 'deactivation');

// Revoke button must not open card
const revokeBtn = page
  .locator('table tbody button')
  .filter({ hasText: /Отключить доступ|Disable access|Изключи достъпа/i })
  .first();
if ((await revokeBtn.count()) > 0) {
  await revokeBtn.click();
  await page.waitForTimeout(500);
  const isBookCard = await page.evaluate(() => {
    const dialogs = [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')];
    if (!dialogs.length) return false;
    const text = dialogs.map((d) => d.textContent || '').join('\n');
    // Book card has workplace tabs; confirm dialog is short
    return /Характеристики|Собственники|Characteristics|Owners|История/i.test(text);
  });
  record('revoke_no_card', !isBookCard ? 'PASS' : 'FAIL', `isBookCard=${isBookCard}`);
  await page.keyboard.press('Escape');
} else {
  record('revoke_no_card', 'BLOCKED', 'no revoke button');
}

// Book section still opens card directly
await page.goto(`http://127.0.0.1:3078/admin?section=${encodeURIComponent('книга')}`, {
  waitUntil: 'domcontentloaded',
  timeout: 60000,
});
await page.waitForSelector('table tbody tr', { timeout: 45000 });
await page.waitForTimeout(700);
await page.locator('table tbody tr').first().click();
await page.waitForTimeout(1200);
const bookModal = page.locator('[role="dialog"], [aria-modal="true"]').first();
const bookOpen = await bookModal.isVisible().catch(() => false);
const bookUrl = decodeURIComponent(page.url());
record(
  'book_direct_still_works',
  bookOpen && bookUrl.includes('книга') ? 'PASS' : 'FAIL',
  `open=${bookOpen} url=${bookUrl.slice(0, 100)}`,
);
await page.screenshot({ path: path.join(OUT, 'ua-book-overlay-book-direct.png') });

await browser.close();
fs.writeFileSync(path.join(OUT, 'ua-book-overlay-verify.json'), JSON.stringify({ results, qBefore }, null, 2));
const fail = results.filter((r) => r.status === 'FAIL').length;
console.log(`FAIL=${fail}`);
process.exit(fail ? 1 : 0);
