/**
 * Book invites actions follow server email_core_is_ready — no send on this script.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

function psql(sql) {
  const tmp = path.join(OUT, '_mail-ready-tmp.sql');
  fs.writeFileSync(tmp, sql, 'utf8');
  return execSync(
    `Get-Content -Raw "${tmp}" | docker exec -i supabase_db_amadeus11-rc8-firstrun-e2e psql -U postgres -d postgres -v ON_ERROR_STOP=1 -At`,
    { encoding: 'utf8', shell: 'powershell.exe' },
  ).trim();
}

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
  await page.waitForTimeout(800);
  await page.evaluate((apt) => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => {
      const t = tr.innerText || '';
      return (t.includes(`№${apt}`) || t.includes(`№ ${apt}`)) && /A\s*\/\s*1|Секция А/.test(t);
    });
    (hit || rows[1] || rows[0])?.click();
  }, n);
  await page.waitForTimeout(1500);
}

async function main() {
  const serverReady = psql(
    `select public.email_core_is_ready()::text || '|' || (select email_enabled::text from complex_email_settings where id=1);`,
  );
  const [ready, enabled] = serverReady.split('|');
  const expectMailOn = /^(t|true)$/i.test(ready) && /^(t|true)$/i.test(enabled);

  // Temporary approve for action label check; restore after. No invite click.
  const invBefore = psql(`select count(*)::text from property_access_invites where property_id=6;`);
  psql(`
    update properties
       set book_card_approved_at = coalesce(book_card_approved_at, now()),
           book_card_approved_by = coalesce(book_card_approved_by, 'admin@e2e.local'),
           book_review_required = false
     where id = 6;
  `);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await openApt(page, 2);
  await page.getByRole('tab', { name: /Приглашения|Invitations|Покани/i }).click();
  await page.waitForTimeout(900);

  const dialog = page.locator('[role="dialog"]');
  const body = await dialog.innerText();
  const sendMail = await dialog
    .getByRole('button', { name: /Отправить приглашение|Send invitation|Изпрати покана/i })
    .count();
  const copyLink = await dialog
    .getByRole('button', {
      name: /Создать и скопировать ссылку|Create and copy invitation link|Създай и копирай линк/i,
    })
    .count();
  const mailReadyAttr = await dialog.locator('[data-book-mail-ready]').first().getAttribute('data-book-mail-ready');

  // Reopen tab — invite count unchanged
  await page.getByRole('tab', { name: /Собственники|Owners|Собственици/i }).click();
  await page.waitForTimeout(300);
  await page.getByRole('tab', { name: /Приглашения|Invitations|Покани/i }).click();
  await page.waitForTimeout(500);
  const invAfterTab = psql(`select count(*)::text from property_access_invites where property_id=6;`);

  await page.screenshot({
    path: path.join(OUT, `book-invites-mail-ready-action-1440-${sha}.png`),
    fullPage: false,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(OUT, `book-invites-mail-ready-action-390-${sha}.png`),
    fullPage: false,
  });

  psql(`
    update properties
       set book_card_approved_at = null,
           book_card_approved_by = null,
           book_card_approved_roster = null
     where id = 6;
  `);

  const report = {
    ok:
      expectMailOn &&
      sendMail > 0 &&
      copyLink === 0 &&
      mailReadyAttr === '1' &&
      invBefore === invAfterTab &&
      !/доставлен|delivered|доставено/i.test(body),
    serverReady: ready,
    serverEnabled: enabled,
    expectMailOn,
    sendMail,
    copyLink,
    mailReadyAttr,
    invBefore,
    invAfterTab,
    note: 'No invite button clicked — no mail/token created by this verify.',
    shots: [
      path.resolve(OUT, `book-invites-mail-ready-action-1440-${sha}.png`),
      path.resolve(OUT, `book-invites-mail-ready-action-390-${sha}.png`),
    ],
    head: sha,
  };
  fs.writeFileSync(path.join(OUT, 'book-invite-mail-ready-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
