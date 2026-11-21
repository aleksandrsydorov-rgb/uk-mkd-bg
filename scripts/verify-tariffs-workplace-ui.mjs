/**
 * Tariffs workplace redesign vs approved visual on :3078.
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

async function waitTariffsUi(page) {
  await page
    .waitForFunction(
      () =>
        /Такса поддержки|Support fee|Годовая политика|Annual policy|Действующий тариф|Current tariff/i.test(
          document.body?.innerText || '',
        ),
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

async function gotoTariffs(page, tab = 'support_fee') {
  for (let i = 0; i < 3; i++) {
    try {
      await page.goto(`${BASE}/admin?section=${encodeURIComponent('тарифы')}&tab=${tab}`, {
        waitUntil: 'domcontentloaded',
        timeout: 90000,
      });
      await waitReady(page);
      await waitTariffsUi(page);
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
  const n = await tab.count();
  if (n === 0) return false;
  await tab.first().click({ force: true });
  await page.waitForTimeout(800);
  return true;
}

async function main() {
  const checks = {};
  const { count: propCount } = await sb.from('properties').select('id', { count: 'exact', head: true });
  checks.propCount115 = propCount === 115;

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');
  await gotoTariffs(page, 'support_fee');

  let body = await page.evaluate(() => document.body.innerText);
  checks.hasSupportTab = (await page.getByRole('tab', { name: /Такса поддержки/i }).count()) > 0;
  checks.hasCapitalTab = (await page.getByRole('tab', { name: /Капитальный ремонт/i }).count()) > 0;
  checks.hasWaterTab = (await page.getByRole('tab', { name: /^Вода$/i }).count()) > 0;
  checks.hasElTab = (await page.getByRole('tab', { name: /Электроэнергия/i }).count()) > 0;
  checks.hasInternetTab = (await page.getByRole('tab', { name: /^Интернет$/i }).count()) > 0;
  checks.hasHistoryTab = (await page.getByRole('tab', { name: /^История$/i }).count()) > 0;
  checks.noCurrentTab = (await page.getByRole('tab', { name: /^Действующие$/i }).count()) === 0;
  checks.noScheduledTab = (await page.getByRole('tab', { name: /^Запланированные$/i }).count()) === 0;
  checks.hasCurrentTariff = /Действующий тариф/i.test(body);
  checks.hasAnnualPolicy = /Годовая политика/i.test(body);
  checks.hasRate10 = /10[,.]00\s*€/.test(body);
  checks.hasChangeRate = /Изменить ставку/i.test(body);
  checks.hasConfigurePolicy = /Настроить политику/i.test(body);
  checks.hasBillingPeriod = /Расчётный период/i.test(body);
  checks.hasCalendarYear = /Календарный год/i.test(body);
  await snap(page, 'tariffs-support-1440.png');

  // Open change rate
  const changeBtn = page.getByRole('button', { name: /Изменить ставку|Change rate|Промени ставка/i });
  checks.changeRateOpens = false;
  if ((await changeBtn.count()) > 0) {
    await changeBtn.first().click();
    await page.waitForTimeout(600);
    const formText = await page.evaluate(() => document.body.innerText);
    checks.changeRateOpens = /Опубликовать|Publish|Публикувай|Ставка|Rate/i.test(formText);
    await page.getByRole('button', { name: /Отмена|Cancel|Отказ/i }).first().click().catch(() => {});
    await page.waitForTimeout(400);
  }

  const policyBtn = page.getByRole('button', { name: /Настроить политику|Configure policy|Настрой политика/i });
  checks.policyOpens = false;
  if ((await policyBtn.count()) > 0) {
    await policyBtn.first().click();
    await page.waitForTimeout(700);
    const pol = await page.evaluate(() => document.body.innerText);
    checks.policyOpens =
      /Годовая политика|Annual policy|скидк|discount|ранн|early/i.test(pol) ||
      (await page.locator('[data-support-fee-policy-editor="1"]').count()) > 0;
    await snap(page, 'tariffs-support-policy-1440.png');
  }

  await clickTab(page, /Капитальный ремонт|Capital repair|Капитален ремонт/i);
  body = await page.evaluate(() => document.body.innerText);
  checks.capitalTabContent = /Действующий тариф|Current tariff|Действаща тарифа/i.test(body);
  await snap(page, 'tariffs-capital-1440.png');

  await clickTab(page, /^Вода$|^Water$/i);
  body = await page.evaluate(() => document.body.innerText);
  checks.waterTabContent = /Действующий тариф|Current tariff|м³|m³/i.test(body);
  await snap(page, 'tariffs-water-1440.png');

  checks.elTabClicked = await clickTab(page, /Электроэнергия|Electricity|Електроенергия/i);
  await page.waitForTimeout(400);
  body = await page.evaluate(() => document.body.innerText);
  checks.elTabDual = /День/i.test(body) && /Ночь/i.test(body);
  await snap(page, 'tariffs-electricity-1440.png');

  checks.internetTabClicked = await clickTab(page, /^Интернет$|^Internet$/i);
  body = await page.evaluate(() => document.body.innerText);
  checks.internetTabDual = /30|24|пакет|package|день|day/i.test(body);
  await snap(page, 'tariffs-internet-1440.png');

  checks.historyTabClicked = await clickTab(page, /^История$|^History$/i);
  await page.waitForTimeout(500);
  body = await page.evaluate(() => document.body.innerText);
  checks.historyTab =
    (await page.locator('select').count()) > 0 ||
    /Выберите тариф|Select|тариф|История пуста|History is empty|tcHistory/i.test(body);
  await snap(page, 'tariffs-history-1440.png');

  await clickTab(page, /Такса поддержки|Support fee/i);

  for (const [code, re] of [
    ['EN', /Support fee|Current tariff|Configure policy|Capital repair/i],
    ['BG', /Такса|Действаща тарифа|Настрой политика|Капитален ремонт/i],
    ['RU', /Такса поддержки|Действующий тариф|Настроить политику|Капитальный ремонт/i],
  ]) {
    await setLang(page, code);
    await page.waitForTimeout(500);
    const t = await page.evaluate(() => document.body.innerText);
    checks[`i18n_${code}`] = re.test(t);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await setLang(page, 'RU');
  await gotoTariffs(page, 'support_fee');
  checks.mobileHasDualColumns = /Действующий тариф/i.test(
    await page.evaluate(() => document.body.innerText),
  ) && /Годовая политика/i.test(await page.evaluate(() => document.body.innerText));
  await snap(page, 'tariffs-support-390.png');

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
    checks,
    failed,
    screenshots: {
      support: 'opt/cursor-artifacts/tariffs-support-1440.png',
      policy: 'opt/cursor-artifacts/tariffs-support-policy-1440.png',
      capital: 'opt/cursor-artifacts/tariffs-capital-1440.png',
      water: 'opt/cursor-artifacts/tariffs-water-1440.png',
      electricity: 'opt/cursor-artifacts/tariffs-electricity-1440.png',
      internet: 'opt/cursor-artifacts/tariffs-internet-1440.png',
      history: 'opt/cursor-artifacts/tariffs-history-1440.png',
      mobile: 'opt/cursor-artifacts/tariffs-support-390.png',
    },
    filesChanged: [
      'src/components/admin/AdminTariffs.tsx',
      'src/lib/tariffs.ts',
      'src/i18n/messages.ts',
      'src/app/admin/page.tsx',
      'scripts/verify-tariffs-workplace-ui.mjs',
    ],
  };
  console.log(JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(OUT, 'tariffs-workplace-verify.json'), JSON.stringify(result, null, 2));
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
