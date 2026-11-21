/**
 * Service lock workplace redesign vs approved visual on :3078.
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
        if (/Rendering\.\.\.|Compiling/i.test(t)) return false;
        if (/Загрузка/i.test(t) && t.replace(/\s+/g, ' ').trim().length < 80) return false;
        return true;
      },
      null,
      { timeout: 180000 },
    )
    .catch(() => {});
}

async function waitLockUi(page) {
  await page
    .waitForFunction(
      () => /По апартаменту|By apartment|Активные блокировки|Active locks/i.test(document.body?.innerText || ''),
      null,
      { timeout: 120000 },
    )
    .catch(() => {});
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(400);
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
  for (let i = 0; i < n; i++) await btns.nth(i).click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);
}

async function gotoLock(page) {
  for (let i = 0; i < 3; i++) {
    try {
      await page.goto(`${BASE}/admin?section=${encodeURIComponent('блокировка')}`, {
        waitUntil: 'domcontentloaded',
        timeout: 90000,
      });
      await waitReady(page);
      await waitLockUi(page);
      await page.waitForTimeout(600);
      return;
    } catch (e) {
      if (i === 2) throw e;
      await page.waitForTimeout(2000);
    }
  }
}

async function snap(page, name) {
  await page.screenshot({ path: path.join(OUT, name), fullPage: false });
}

async function clickTab(page, re) {
  const tab = page.getByRole('tab', { name: re });
  if ((await tab.count()) === 0) return false;
  await tab.first().click({ force: true });
  await page.waitForTimeout(700);
  return true;
}

async function main() {
  const checks = {};
  const { count: propCount } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115 = propCount === 115;

  const { data: locks } = await sb.rpc('list_property_service_locks');
  const activeCount = Array.isArray(locks) ? locks.length : 0;

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');
  await gotoLock(page);

  let body = await page.evaluate(() => document.body.innerText);
  checks.hasByAptTab = (await page.getByRole('tab', { name: /По апартаменту|By apartment/i }).count()) > 0;
  checks.hasActiveTab = (await page.getByRole('tab', { name: /Активные блокировки|Active locks/i }).count()) > 0;
  checks.hasHistoryTab = (await page.getByRole('tab', { name: /^История$|^History$/i }).count()) > 0;
  checks.emptyState = /Апартамент не выбран|No apartment selected/i.test(body);
  checks.emptyHint = /Выберите апартамент, чтобы посмотреть|Select an apartment to see/i.test(body);
  checks.noDupManageTitle = !/Управление услугами/i.test(body);
  await snap(page, 'service-lock-empty-1440.png');

  // Select first apartment from combobox
  const combo = page.getByRole('combobox').first();
  await combo.click();
  await page.waitForTimeout(400);
  const option = page.locator('[role="option"]').first();
  checks.canSelectApt = (await option.count()) > 0;
  if (checks.canSelectApt) {
    await option.click();
    await page.waitForTimeout(800);
  }
  body = await page.evaluate(() => document.body.innerText);
  checks.hasScopes = /Ограничить доступ к|Restrict access/i.test(body);
  checks.hasWholeCabinet = /Весь кабинет|Whole cabinet/i.test(body);
  checks.hasChosenOrIncluded =
    /Выбрано|Selected|Включено в|Included in/i.test(body);
  checks.hasFuture = /Будущие модули|Future modules/i.test(body);
  checks.hasNote = /Внутренняя заметка|Internal note/i.test(body);
  checks.hasLockBtn = /Заблокировать|Lock services/i.test(body);
  checks.noDupAptCard =
    (body.match(/Апартамент №|Apartment No/gi) || []).length <= 2;
  await snap(page, 'service-lock-selected-all-1440.png');

  // Toggle off whole cabinet, pick requests
  const whole = page.getByRole('button', { name: /Весь кабинет|Whole cabinet/i });
  if ((await whole.count()) > 0) {
    await whole.first().click();
    await page.waitForTimeout(400);
  }
  const requests = page.getByRole('button', { name: /^Заявки$|^Requests$/i });
  if ((await requests.count()) > 0) {
    await requests.first().click();
    await page.waitForTimeout(400);
  }
  body = await page.evaluate(() => document.body.innerText);
  checks.individualSelect = /Выбрано|Selected/i.test(body);
  await snap(page, 'service-lock-selected-services-1440.png');

  await clickTab(page, /Активные блокировки|Active locks/i);
  body = await page.evaluate(() => document.body.innerText);
  checks.activeTabOk =
    activeCount === 0
      ? /Нет активных блокировок|No active locks/i.test(body)
      : /Разблокировать|Unlock|Заблокирован|Locked/i.test(body);
  const activeTabText = await page.getByRole('tab', { name: /Активные блокировки|Active locks/i }).first().innerText();
  checks.activeCountMatches = activeTabText.includes(String(activeCount));
  await snap(page, 'service-lock-active-1440.png');

  await clickTab(page, /^История$|^History$/i);
  body = await page.evaluate(() => document.body.innerText);
  checks.historyTabOk =
    /История|History|Записей в истории|No history|Событие|Event/i.test(body);
  await snap(page, 'service-lock-history-1440.png');

  await clickTab(page, /По апартаменту|By apartment/i);

  for (const [code, re] of [
    ['EN', /By apartment|Active locks|No apartment selected|Whole cabinet/i],
    ['BG', /По апартамент|Активни блокирания|Апартаментът не е избран|Целият кабинет/i],
    ['RU', /По апартаменту|Активные блокировки|Апартамент не выбран|Весь кабинет/i],
  ]) {
    await setLang(page, code);
    await page.waitForTimeout(500);
    // ensure by-apt and clear selection for empty copy checks on RU
    if (code === 'RU') {
      const clear = page.getByRole('button', { name: /Сбросить|Clear|Изчисти/i });
      if ((await clear.count()) > 0) await clear.first().click().catch(() => {});
      await page.waitForTimeout(400);
    }
    const t = await page.evaluate(() => document.body.innerText);
    checks[`i18n_${code}`] = re.test(t);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await setLang(page, 'RU');
  await gotoLock(page);
  checks.mobileEmpty = /Апартамент не выбран|По апартаменту/i.test(
    await page.evaluate(() => document.body.innerText),
  );
  await snap(page, 'service-lock-empty-390.png');

  const { count: propCount2 } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115Final = propCount2 === 115;

  await browser.close();

  const failed = Object.entries(checks)
    .filter(([, v]) => !v)
    .map(([k]) => k);
  const result = {
    ok: failed.length === 0,
    sha,
    base: BASE,
    activeCount,
    checks,
    failed,
    screenshots: {
      empty: 'opt/cursor-artifacts/service-lock-empty-1440.png',
      selectedAll: 'opt/cursor-artifacts/service-lock-selected-all-1440.png',
      selectedServices: 'opt/cursor-artifacts/service-lock-selected-services-1440.png',
      active: 'opt/cursor-artifacts/service-lock-active-1440.png',
      history: 'opt/cursor-artifacts/service-lock-history-1440.png',
      mobile: 'opt/cursor-artifacts/service-lock-empty-390.png',
    },
    filesChanged: [
      'src/components/admin/AdminServiceLock.tsx',
      'src/i18n/messages.ts',
      'scripts/verify-service-lock-workplace-ui.mjs',
    ],
  };
  console.log(JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(OUT, 'service-lock-workplace-verify.json'), JSON.stringify(result, null, 2));
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
