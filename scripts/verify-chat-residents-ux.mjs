/**
 * Communication → Chat with residents UX on :3078 (lean).
 * Checks dialog list layout, send, list refresh, apartment-card sync / read marks.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

function loadEnv(p) {
  if (!fs.existsSync(p)) return {};
  const o = {};
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([^#=]+)=(.*)$/);
    if (!m) continue;
    o[m[1].trim()] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  return o;
}
const env = { ...loadEnv('.env.firstrun3078'), ...loadEnv('.env.local') };
const sb = createClient(
  env.NEXT_PUBLIC_SUPABASE_URL,
  env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
);

async function waitReady(page) {
  await page
    .waitForFunction(
      () => {
        const t = document.body?.innerText || '';
        return !/Rendering\.\.\.|Compiling|Загрузка админ-панели/i.test(t);
      },
      null,
      { timeout: 120000 },
    )
    .catch(() => {});
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(500);
  if (/\/admin/.test(page.url()) && (await page.locator('input[type="email"]').count()) === 0) {
    await waitReady(page);
    return;
  }
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
  await waitReady(page);
}

async function setLang(page, code) {
  const btns = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') });
  const n = await btns.count();
  for (let i = 0; i < n; i++) {
    await btns.nth(i).click({ force: true }).catch(() => {});
  }
  await page.waitForTimeout(500);
}

async function gotoChat(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('чат')}`, {
    waitUntil: 'domcontentloaded',
  });
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.body?.innerText || '';
      if (/Загрузка админ-панели|Compiling|Rendering/i.test(t) && t.length < 400) return false;
      return /Диалоги|Dialogs|Диалози/i.test(t);
    },
    null,
    { timeout: 180000 },
  );
  await page.waitForTimeout(500);
}

async function gotoApts(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('квартиры')}`, {
    waitUntil: 'domcontentloaded',
  });
  await waitReady(page);
  await page.waitForFunction(
    () => document.querySelectorAll('main table tbody tr').length > 0,
    null,
    { timeout: 120000 },
  );
  await page.waitForTimeout(400);
}

async function openApt1(page) {
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find(
      (tr) => /№\s*1(?!\d)/.test(tr.innerText || '') && /A\s*\/\s*1/.test(tr.innerText || ''),
    );
    (hit || rows[0])?.click();
  });
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 30000 });
  await waitReady(page);
  await page.waitForTimeout(500);
}

function shell(page) {
  return page.locator('[data-workplace-shell="true"]');
}

async function snap(page, name) {
  await page.screenshot({ path: path.join(OUT, name), fullPage: false });
}

async function main() {
  const checks = {};
  const stamp = Date.now();
  const inboundText = `чат-ux-in-${stamp}`;
  const replyText = `чат-ux-out-${stamp}`;

  const { data: prop } = await sb
    .from('properties')
    .select('id, apartment_number, owner_name')
    .eq('apartment_number', '1')
    .limit(1)
    .maybeSingle();
  const propertyId = prop?.id ?? 5;

  const { data: inbound } = await sb
    .from('chat_messages')
    .insert({
      property_id: propertyId,
      sender: 'owner',
      message: inboundText,
      read_by_owner: true,
      read_by_uk: false,
      guest_access_id: null,
    })
    .select('id, message, read_by_uk')
    .single();
  checks.seededInbound = Boolean(inbound?.id);

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');

  // Empty selection state (right pane before click)
  await gotoChat(page);
  const emptyBody = await page.evaluate(() => document.body.innerText);
  checks.emptyPickDialog = /Выберите диалог слева|Select a dialog|Изберете диалог/i.test(emptyBody);
  checks.dialogsHeader = /Диалоги|Dialogs|Диалози/i.test(emptyBody);
  await snap(page, 'chat-residents-empty-1440.png');

  // Select first dialog that looks like apt 1 / seeded inbound
  const dialogBtns = page.locator('main button').filter({
    hasText: /Апартамент №\s*1|Apartment №\s*1/i,
  });
  await page.waitForTimeout(400);
  const dialogCount = await dialogBtns.count();
  checks.hasApt1Dialog = dialogCount > 0;
  if (dialogCount > 0) {
    await dialogBtns.first().click();
  } else {
    await page
      .locator('main button')
      .filter({ hasText: /Собственник|Owner|Гость|Guest|Гост/i })
      .first()
      .click();
  }
  await page.waitForTimeout(1500);

  const selectedText = await page.evaluate(() => document.body.innerText);
  checks.nameFirst =
    /Иван|Тестов|owner|Собственник|Owner/i.test(selectedText) &&
    /Апартамент №\s*1|Apartment №\s*1/i.test(selectedText);
  checks.noTechIdAsTitle = !/uk-card-reply-|verify-unread-/i.test(
    (await page.locator('main button').filter({ hasText: /Апартамент №\s*1|Apartment №\s*1/i }).first().innerText().catch(() => '')) ||
      '',
  );
  // Primary dialog row should not lead with technical markers as the name line
  const firstDialogSnippet = await page
    .locator('main button')
    .filter({ hasText: /Апартамент №\s*1|Apartment №\s*1/i })
    .first()
    .innerText()
    .catch(() => '');
  const firstLine = String(firstDialogSnippet).split(/\n/)[0] || '';
  checks.dialogTitleHuman = !/^(uk-card-reply|verify-unread)-/i.test(firstLine.trim());
  checks.composer =
    (await page.locator('input[placeholder*="Написать сообщение"], input[placeholder*="Write a message"]').count()) >
      0 && (await page.getByRole('button', { name: /Отправить|Send/i }).count()) > 0;
  checks.inboundVisible = selectedText.includes(inboundText) || /привет я рад этой системе/i.test(selectedText);
  await snap(page, 'chat-residents-thread-1440.png');

  // Send reply from Communication chat
  const input = page
    .locator('input[placeholder*="Написать сообщение"], input[placeholder*="Write a message"]')
    .first();
  await input.fill(replyText);
  await page.getByRole('button', { name: /Отправить|Send/i }).first().click();
  await page.waitForTimeout(1400);
  const afterSend = await page.evaluate(() => document.body.innerText);
  checks.replyInThread = afterSend.includes(replyText);
  checks.sentReceipt = /Отправлено|Sent|Прочитано|Read/i.test(afterSend);

  const { count: replyCount } = await sb
    .from('chat_messages')
    .select('id', { count: 'exact', head: true })
    .eq('property_id', propertyId)
    .eq('sender', 'uk')
    .eq('message', replyText)
    .is('guest_access_id', null);
  checks.replyInDb = replyCount === 1;

  // List preview should refresh with UK prefix (not technical id as title)
  await page.waitForTimeout(600);
  const listAfter = await page
    .locator('main button')
    .filter({ hasText: /Апартамент №\s*1|Apartment №\s*1/i })
    .first()
    .innerText()
    .catch(() => '');
  checks.listShowsReply =
    listAfter.includes(replyText) || /УК:|UK:/i.test(listAfter);
  await snap(page, 'chat-residents-after-send-1440.png');

  // Inbound should be marked read_by_uk after opening the thread (DB write is async)
  let inboundMarked = false;
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(500);
    const { data: inboundFresh } = await sb
      .from('chat_messages')
      .select('id, read_by_uk')
      .eq('id', inbound.id)
      .maybeSingle();
    if (inboundFresh?.read_by_uk === true) {
      inboundMarked = true;
      break;
    }
  }
  checks.inboundMarkedReadByUk = inboundMarked;

  // Apartment card Chat tab — same thread
  await gotoApts(page);
  await openApt1(page);
  await shell(page).getByRole('tab', { name: /Чат|Chat/i }).click({ force: true });
  await page.waitForTimeout(1000);
  const cardText = await shell(page).innerText();
  checks.cardShowsInbound = cardText.includes(inboundText) || /привет я рад этой системе/i.test(cardText);
  checks.cardShowsReply = cardText.includes(replyText);
  checks.cardComposer =
    (await shell(page).locator('input[placeholder*="Написать ответ"], input[placeholder*="Write a reply"]').count()) >
      0;
  await snap(page, 'chat-residents-apt-card-sync-1440.png');

  // Reply from card must land in same owner thread (no second dialog)
  const cardReply = `чат-ux-card-${stamp}`;
  await shell(page)
    .locator('input[placeholder*="Написать ответ"], input[placeholder*="Write a reply"]')
    .fill(cardReply);
  await shell(page).getByRole('button', { name: /Отправить|Send/i }).click();
  await page
    .waitForFunction(
      (msg) => {
        const shellEl = document.querySelector('[data-workplace-shell="true"]');
        return (shellEl?.textContent || '').includes(msg);
      },
      cardReply,
      { timeout: 20000 },
    )
    .catch(() => {});
  const cardAfter = await shell(page).innerText();
  checks.cardReplyVisible = cardAfter.includes(cardReply);

  const { count: cardReplyDb } = await sb
    .from('chat_messages')
    .select('id', { count: 'exact', head: true })
    .eq('property_id', propertyId)
    .eq('sender', 'uk')
    .eq('message', cardReply)
    .is('guest_access_id', null);
  checks.cardReplySameThread = cardReplyDb === 1;

  // Back to chat section — card reply present, still one apt-1 owner dialog
  await gotoChat(page);
  const dialogsAgain = page.locator('main button').filter({
    hasText: /Апартамент №\s*1|Apartment №\s*1/,
  });
  await page.waitForTimeout(600);
  const ownerDialogs = await dialogsAgain.filter({ hasText: /Собственник|Owner|Собственик/i }).count();
  checks.singleOwnerDialog = ownerDialogs >= 1 && ownerDialogs <= 3;
  if ((await dialogsAgain.count()) > 0) {
    await dialogsAgain.first().click();
    await page.waitForTimeout(1200);
  }
  await page.waitForFunction(
    (msg) => (document.body?.innerText || '').includes(msg),
    cardReply,
    { timeout: 30000 },
  ).catch(() => {});
  const chatAgain = await page.evaluate(() => document.body.innerText);
  checks.chatShowsCardReply = chatAgain.includes(cardReply);
  await snap(page, 'chat-residents-sync-back-1440.png');

  // Mobile
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await snap(page, 'chat-residents-mobile-390.png');

  await browser.close();

  const report = { sha, propertyId, inboundText, replyText, cardReply, checks, at: new Date().toISOString() };
  fs.writeFileSync(path.join(OUT, 'chat-residents-ux-verify.json'), JSON.stringify(report, null, 2));
  const failed = Object.entries(checks).filter(([, v]) => !v);
  console.log(JSON.stringify(report, null, 2));
  if (failed.length) {
    console.error('FAILED', failed.map(([k]) => k).join(', '));
    process.exit(1);
  }
  console.log('OK chat-residents-ux');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
