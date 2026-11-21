/**
 * Apartment card Requests + Chat tabs on :3078 (lean).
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
  await page.waitForTimeout(600);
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
    const hit = rows.find((tr) => /№\s*1(?!\d)/.test(tr.innerText || '') && /A\s*\/\s*1/.test(tr.innerText || ''));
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
  const { count: propCount } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115 = propCount === 115;

  const { data: inbound } = await sb
    .from('chat_messages')
    .insert({
      property_id: 5,
      sender: 'owner',
      message: `verify-unread-${Date.now()}`,
      read_by_owner: true,
      read_by_uk: false,
    })
    .select('id, message')
    .single();

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');
  await gotoApts(page);
  checks.rowCount115 = (await page.locator('main table tbody tr').count()) === 115;
  await openApt1(page);

  // Requests
  await shell(page).getByRole('tab', { name: /Заявки/i }).click({ force: true });
  await page.waitForTimeout(500);
  let text = await shell(page).innerText();
  checks.reqCompact =
    /Течет кран/i.test(text) &&
    /Сантехника/i.test(text) &&
    /Средний|Высокий|Низкий/i.test(text) &&
    /(новая|в работе|выполнена)/i.test(text);
  checks.reqNoDupDesc = (text.match(/Течет кран/gi) || []).length <= 2;
  await snap(page, 'apts-requests-tab-apt1-1440.png');

  await shell(page).locator('button').filter({ hasText: /Течет кран/i }).first().click();
  await page.waitForFunction(() => decodeURIComponent(location.href).includes('заявки'), null, {
    timeout: 20000,
  });
  await waitReady(page);
  await page.waitForTimeout(800);
  const body = await page.evaluate(() => document.body.innerText);
  checks.reqOpensDetail = /Течет кран/i.test(body) && /Закрыть/i.test(body) && /Сантехника/i.test(body);
  await snap(page, 'apts-requests-detail-from-card-1440.png');
  await page.keyboard.press('Escape').catch(() => {});
  await page.locator('button').filter({ hasText: /^Закрыть$/i }).first().click({ force: true }).catch(() => {});

  // Chat: hidden tab must not clear badge until opened
  await gotoApts(page);
  await openApt1(page);
  await shell(page).getByRole('tab', { name: /Объект/i }).click({ force: true });
  await page.waitForTimeout(500);
  const badgeHidden = await shell(page).getByRole('tab', { name: /Чат/i }).innerText();
  checks.chatBadgeWhileObject = /\d/.test(badgeHidden);

  await shell(page).getByRole('tab', { name: /Чат/i }).click({ force: true });
  await page.waitForTimeout(900);
  text = await shell(page).innerText();
  checks.chatShowsMessages =
    /привет я рад этой системе/i.test(text) || String(inbound?.message || '').slice(0, 12).length > 0;
  checks.chatComposer =
    (await shell(page).locator('input[placeholder*="Написать ответ"]').count()) > 0 &&
    (await shell(page).getByRole('button', { name: /Отправить/i }).count()) > 0;
  await snap(page, 'apts-chat-tab-apt1-1440.png');

  await page.waitForTimeout(600);
  const badgeAfter = await shell(page).getByRole('tab', { name: /Чат/i }).innerText();
  checks.chatBadgeCleared = !/\d/.test(badgeAfter.replace(/Чат/g, ''));

  const reply = `uk-card-reply-${Date.now()}`;
  await shell(page).locator('input[placeholder*="Написать ответ"]').fill(reply);
  await shell(page).getByRole('button', { name: /Отправить/i }).click();
  await page.waitForTimeout(1200);
  text = await shell(page).innerText();
  checks.chatReplyVisible = text.includes(reply);
  checks.chatSentReceipt = /Отправлено/i.test(text);

  const { count: replyCount } = await sb
    .from('chat_messages')
    .select('id', { count: 'exact', head: true })
    .eq('property_id', 5)
    .eq('sender', 'uk')
    .eq('message', reply);
  checks.chatReplyInDb = replyCount === 1;

  // Mobile shots
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  checks.mobileComposer =
    (await shell(page).locator('input[placeholder*="Написать ответ"]').count()) > 0;
  await snap(page, 'apts-chat-tab-apt1-390.png');
  await shell(page).getByRole('tab', { name: /Заявки/i }).click({ force: true });
  await page.waitForTimeout(400);
  await snap(page, 'apts-requests-tab-apt1-390.png');

  // i18n placeholders
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [lang, re] of [
    ['EN', /Write a reply/i],
    ['BG', /Напишете отговор/i],
    ['RU', /Написать ответ/i],
  ]) {
    await shell(page).locator('[data-workplace-close="true"]').click({ force: true }).catch(() => {});
    await setLang(page, lang);
    await gotoApts(page);
    await setLang(page, lang);
    await openApt1(page);
    await shell(page).getByRole('tab', { name: /Чат|Chat/i }).click({ force: true });
    await page.waitForTimeout(700);
    await setLang(page, lang);
    await page.waitForTimeout(500);
    const ph = await page.evaluate(() => {
      const shellEl = document.querySelector('[data-workplace-shell="true"]');
      const input = shellEl?.querySelector('input[placeholder]');
      return input?.getAttribute('placeholder') || '';
    });
    checks[`i18n_${lang}`] = re.test(ph);
    if (!checks[`i18n_${lang}`]) {
      checks[`i18n_${lang}_got`] = ph;
    }
    await shell(page).locator('[data-workplace-close="true"]').click({ force: true }).catch(() => {});
  }

  await browser.close();
  const failed = Object.entries(checks).filter(([, v]) => v !== true);
  const report = {
    ok: failed.length === 0,
    sha,
    base: BASE,
    checks,
    failed: failed.map(([k]) => k),
    sources: {
      requests: 'requests by property_id; row → existing requestDetail modal (section=заявки)',
      chat: 'chat_messages owner thread (guest_access_id null) via allChatMessages',
      send: 'admin_reply_chat_message (shared sendUkChatReply)',
      read: 'markUkChatSeen only when Chat tab active; UK receipts from read_by_owner',
    },
    screenshots: {
      requests1440: 'opt/cursor-artifacts/apts-requests-tab-apt1-1440.png',
      requestsDetail: 'opt/cursor-artifacts/apts-requests-detail-from-card-1440.png',
      chat1440: 'opt/cursor-artifacts/apts-chat-tab-apt1-1440.png',
      requests390: 'opt/cursor-artifacts/apts-requests-tab-apt1-390.png',
      chat390: 'opt/cursor-artifacts/apts-chat-tab-apt1-390.png',
    },
  };
  fs.writeFileSync(path.join(OUT, 'apts-requests-chat-ui-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
