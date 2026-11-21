/**
 * Book card Invitations tab on :3078. Mocks approve via temporary DB flag; restores after.
 * Does not click Send (no real mail). No sidebar/filter loss checks via same open card.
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
  const tmp = path.join(OUT, '_invites-ui-tmp.sql');
  fs.writeFileSync(tmp, sql, 'utf8');
  return execSync(
    `Get-Content -Raw "${tmp}" | docker exec -i supabase_db_amadeus11-rc8-firstrun-e2e psql -U postgres -d postgres -v ON_ERROR_STOP=1 -At`,
    { encoding: 'utf8', shell: 'powershell.exe' },
  ).trim();
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(500);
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
        (t.includes(`№${apt}`) || t.includes(`№ ${apt}`)) && /A\s*\/\s*1|Секция А/.test(t)
      );
    });
    (hit || rows[1] || rows[0])?.click();
  }, n);
  await page.waitForTimeout(1600);
}

async function main() {
  // Ensure apt2 unapproved before before-shot
  psql(`
    update properties set book_card_approved_at = null, book_card_approved_by = null,
      book_card_approved_roster = null where id = 6 and book_card_approved_at is not null;
    select coalesce(book_card_approved_at::text,'null') from properties where id=6;
  `);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await openApt(page, 2);

  const tabs = page.locator('[role="dialog"] [role="tab"]');
  const tabLabels = await tabs.allTextContents();
  const hasInvitesTab = tabLabels.some((x) => /Приглашения|Invitations|Покани/.test(x));
  const orderOk =
    tabLabels.findIndex((x) => /Характеристики|Characteristics/.test(x)) <
      tabLabels.findIndex((x) => /Собственник|Owners|Собствениц/.test(x)) &&
    tabLabels.findIndex((x) => /Собственник|Owners|Собствениц/.test(x)) <
      tabLabels.findIndex((x) => /Приглашения|Invitations|Покани/.test(x)) &&
    tabLabels.findIndex((x) => /Приглашения|Invitations|Покани/.test(x)) <
      tabLabels.findIndex((x) => /История|History|История/.test(x));

  await page.getByRole('tab', { name: /Приглашения|Invitations|Покани/i }).click();
  await page.waitForTimeout(500);
  const beforeBody = await page.locator('[role="dialog"]').innerText();
  const beforeGate = /Сначала утвердите карточку|Approve the card first|Първо утвърдете картата/.test(
    beforeBody,
  );
  const beforeSend = await page
    .locator('[role="dialog"]')
    .getByRole('button', { name: /Создать ссылку|Create link|Създай линк|Повторно|Resend/i })
    .count();

  await page.screenshot({
    path: path.join(OUT, `book-invites-apt2-before-approve-1440-${sha}.png`),
    fullPage: false,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(OUT, `book-invites-apt2-before-approve-390-${sha}.png`),
    fullPage: false,
  });

  // Mock approve (temporary) — no invite rows created by this UPDATE alone
  const invBefore = psql(`select count(*)::text from property_access_invites where property_id=6;`);
  psql(`
    update properties
       set book_card_approved_at = now(),
           book_card_approved_by = 'admin@e2e.local',
           book_review_required = false
     where id = 6;
  `);

  await page.setViewportSize({ width: 1440, height: 900 });
  // Reload card without leaving section: reopen apt
  await openApt(page, 2);
  await page.getByRole('tab', { name: /Приглашения|Invitations|Покани/i }).click();
  await page.waitForTimeout(700);
  const afterBody = await page.locator('[role="dialog"]').innerText();
  const afterGateGone = !/Сначала утвердите карточку|Approve the card first|Първо утвърдете картата/.test(
    afterBody,
  );
  const showsOwner =
    /Збигнев|2@i\.ua/.test(afterBody) && /Не отправлено|Not sent|Не е изпратена|Ожидает|Pending/.test(afterBody);
  const sendVisible = await page
    .locator('[role="dialog"]')
    .getByRole('button', { name: /Создать ссылку|Create link|Създай линк/i })
    .count();

  await page.screenshot({
    path: path.join(OUT, `book-invites-apt2-after-approve-mock-1440-${sha}.png`),
    fullPage: false,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await page.screenshot({
    path: path.join(OUT, `book-invites-apt2-after-approve-mock-390-${sha}.png`),
    fullPage: false,
  });

  // Reopen tab — still no new invites
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('tab', { name: /Собственники|Owners|Собственици/i }).click();
  await page.waitForTimeout(300);
  await page.getByRole('tab', { name: /Приглашения|Invitations|Покани/i }).click();
  await page.waitForTimeout(400);
  const invAfter = psql(`select count(*)::text from property_access_invites where property_id=6;`);

  // Restore apt2 unapproved (mock only)
  psql(`
    update properties
       set book_card_approved_at = null,
           book_card_approved_by = null,
           book_card_approved_roster = null
     where id = 6;
    select count(*)::text from properties where archived_at is null;
  `);

  const report = {
    ok:
      hasInvitesTab &&
      orderOk &&
      beforeGate &&
      beforeSend === 0 &&
      afterGateGone &&
      showsOwner &&
      sendVisible > 0 &&
      invBefore === invAfter,
    hasInvitesTab,
    orderOk,
    tabLabels,
    beforeGate,
    beforeSend,
    afterGateGone,
    showsOwner,
    sendVisible,
    invBefore,
    invAfter,
    invitePath:
      'admin_create_property_invite + emailCoreNotifyPb1Invite (client). Approve returns invite_sent:false and does not insert invites.',
    shots: [
      path.resolve(OUT, `book-invites-apt2-before-approve-1440-${sha}.png`),
      path.resolve(OUT, `book-invites-apt2-before-approve-390-${sha}.png`),
      path.resolve(OUT, `book-invites-apt2-after-approve-mock-1440-${sha}.png`),
      path.resolve(OUT, `book-invites-apt2-after-approve-mock-390-${sha}.png`),
    ],
    head: sha,
  };
  fs.writeFileSync(path.join(OUT, 'book-invites-tab-ui-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
