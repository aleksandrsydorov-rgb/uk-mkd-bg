/**
 * Apartment card Water + Electricity tabs vs approved visuals on :3078.
 * Read-only pay open (no real payment RPC). Checks №1 discrepancy fix.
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
        if (/Загрузка админ-панели/i.test(t)) return false;
        return true;
      },
      null,
      { timeout: 180000 },
    )
    .catch(() => {});
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(600);
  if (/\/admin/.test(page.url())) {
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
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(200);
  const btn = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') });
  if (await btn.count()) {
    await btn.first().click({ force: true });
    await page.waitForTimeout(450);
  }
}

async function gotoApts(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('квартиры')}`, {
    waitUntil: 'domcontentloaded',
  });
  await waitReady(page);
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 120000 });
  await page.waitForTimeout(600);
}

function shell(page) {
  return page.locator('[data-workplace-shell="true"]');
}

async function openApt1(page) {
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => /№\s*1(?!\d)/.test(tr.innerText || '') && /A\s*\/\s*1/.test(tr.innerText || ''));
    (hit || rows[0])?.click();
  });
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 30000 });
  await page.waitForTimeout(700);
}

async function snap(page, name) {
  const p = path.join(OUT, name);
  await page.screenshot({ path: p, fullPage: false });
  return p;
}

async function main() {
  const checks = {};
  const { count: propCount } = await sb
    .from('properties')
    .select('id', { count: 'exact', head: true })
    .is('archived_at', null);
  checks.propCount115 = propCount === 115;

  const waterReading = await sb
    .from('water_readings')
    .select('id, meter_id, previous_value, current_value, reading_date, status')
    .eq('property_id', 5)
    .eq('reading_date', '2026-11-20')
    .order('created_at', { ascending: false });
  const hit277 = (waterReading.data ?? []).find(
    (r) => Number(r.previous_value) === 277 && Number(r.current_value) === 300,
  );
  checks.dbHasWaterReading20261120 = Boolean(hit277);
  checks.discrepancyCause =
    'Apartment card previously read legacy meter_readings; water module uses water_meters + water_readings';

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');
  await gotoApts(page);
  checks.rowCount115 = (await page.locator('main table tbody tr').count()) === 115;

  await openApt1(page);

  // --- Water ---
  await shell(page).getByRole('tab', { name: /Вода|Water/i }).click();
  await page
    .waitForFunction(
      () => {
        const t = document.querySelector('[data-workplace-shell="true"]')?.textContent || '';
        return /Баланс по воде|Water balance|Салдо по вода/i.test(t) && /60805740/.test(t);
      },
      null,
      { timeout: 60000 },
    )
    .catch(() => null);
  await page.waitForTimeout(600);
  let text = await shell(page).innerText();
  checks.waterHasBalanceBlock = /Баланс по воде/.test(text);
  checks.waterHasPayBtn = /Зарегистрировать оплату/.test(text);
  checks.waterHasMetersBlock = /Счётчики и последние показания/.test(text);
  checks.waterShowsMeter60805740 = /60805740/.test(text);
  checks.waterShows277to300 = /277/.test(text) && /300/.test(text);
  checks.waterShowsAccepted = /Принято/.test(text);
  checks.waterNotEmptyLegacyMsg = !/Показаний счётчиков нет/.test(text);
  checks.elTabNoCountOnWater = !(await shell(page)
    .getByRole('tab', { name: /Электроэнергия|Electricity|Електроенергия/i })
    .evaluate((el) => /\d/.test((el.textContent || '').replace(/Электроэнергия|Electricity|Електроенергия/gi, '')))
    .catch(() => true));

  const shotWater = await snap(page, 'apts-water-tab-apt1-1440.png');

  await shell(page)
    .getByRole('button', { name: /Зарегистрировать оплату|Register payment|Регистриране/i })
    .click();
  await page.waitForURL((u) => /tab=payments/.test(u.href) && /property=5/.test(u.href), {
    timeout: 20000,
  });
  await waitReady(page);
  await page.waitForSelector('[role="dialog"]', { timeout: 20000 }).catch(() => null);
  checks.waterPayNavigates =
    decodeURIComponent(page.url()).includes('section=вода') || /вода|water/i.test(decodeURIComponent(page.url()));
  checks.waterPayModal = (await page.locator('[role="dialog"]').count()) > 0;
  await snap(page, 'apts-water-tab-pay-opens-1440.png');

  // --- Electricity ---
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('квартиры')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { timeout: 45000 });
  await openApt1(page);
  await shell(page).getByRole('tab', { name: /Электроэнергия|Electricity|Електроенергия/i }).click();
  await page
    .waitForFunction(
      () => {
        const t = document.querySelector('[data-workplace-shell="true"]')?.textContent || '';
        return /Баланс по электроэнергии|Electricity balance|Салдо по електроенергия/i.test(t);
      },
      null,
      { timeout: 60000 },
    )
    .catch(() => null);
  await page.waitForTimeout(800);
  text = await shell(page).innerText();
  checks.elHasBalanceBlock = /Баланс по электроэнергии/.test(text);
  checks.elHasPayBtn = /Зарегистрировать оплату/.test(text);
  checks.elHasReadingsBlock = /Показания электроэнергии/.test(text);
  checks.elHasFeb2026 = /15\.02\.2026/.test(text) && /20/.test(text) && /8/.test(text);
  checks.elHasJan2026 = /15\.01\.2026/.test(text) && /10/.test(text) && /4/.test(text);
  checks.elHasApr2024 = /04\.04\.2024/.test(text) && /5/.test(text);
  checks.elHasSubmitter = /admin@e2e\.local/.test(text);
  checks.elTextSample = text.slice(0, 500);
  checks.elTabLabelNoCount = !(await shell(page)
    .getByRole('tab', { name: /Электроэнергия|Electricity|Електроенергия/i })
    .evaluate((el) => /\d/.test((el.textContent || '').replace(/Электроэнергия|Electricity|Електроенергия/gi, '')))
    .catch(() => true));

  const shotEl = await snap(page, 'apts-el-tab-apt1-1440.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const shotEl390 = await snap(page, 'apts-el-tab-apt1-390.png');

  await page.setViewportSize({ width: 1440, height: 900 });
  await shell(page)
    .getByRole('button', { name: /Зарегистрировать оплату|Register payment|Регистриране/i })
    .click();
  await page.waitForURL((u) => /tab=payments/.test(u.href) && /property=5/.test(u.href), {
    timeout: 20000,
  });
  await waitReady(page);
  await page.waitForTimeout(1200);
  await page.waitForSelector('[role="dialog"], [data-admin-modal-overlay="true"]', { timeout: 25000 }).catch(() => null);
  checks.elPayNavigates =
    decodeURIComponent(page.url()).includes('электроэнергия') ||
    /электр|electricity/i.test(decodeURIComponent(page.url()));
  checks.elPayModal =
    (await page.locator('[role="dialog"]').count()) > 0 ||
    (await page.locator('[data-admin-modal-overlay="true"]').count()) > 0;
  await snap(page, 'apts-el-tab-pay-opens-1440.png');

  // Water mobile + i18n spot-check
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('квартиры')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { timeout: 45000 });
  await openApt1(page);
  await shell(page).getByRole('tab', { name: /Вода|Water/i }).click();
  await page.waitForTimeout(1000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  const shotWater390 = await snap(page, 'apts-water-tab-apt1-390.png');

  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [code, waterTitle, elTitle] of [
    ['EN', /Water balance/i, /Electricity balance/i],
    ['BG', /Салдо по вода/i, /Салдо по електроенергия/i],
  ]) {
    await shell(page).locator('[data-workplace-close="true"]').click().catch(() => {});
    await setLang(page, code);
    await gotoApts(page);
    await openApt1(page);
    await shell(page).getByRole('tab', { name: /Water|Вода|Вода/i }).click();
    await page.waitForTimeout(900);
    text = await shell(page).innerText();
    checks[`i18n_${code}_water`] = waterTitle.test(text);
    await snap(page, `apts-water-tab-${code.toLowerCase()}-1440.png`);
    await shell(page).getByRole('tab', { name: /Electricity|Электро|Електро/i }).click();
    await page.waitForTimeout(900);
    text = await shell(page).innerText();
    checks[`i18n_${code}_el`] = elTitle.test(text);
    await snap(page, `apts-el-tab-${code.toLowerCase()}-1440.png`);
  }

  await browser.close();

  const report = {
    sha,
    base: BASE,
    checks,
    sources: {
      waterBalance: 'get_water_balance',
      waterMeters: 'water_meters (retired_at is null)',
      waterReadings: 'water_readings → presentMeterReadingStatus (not legacy meter_readings)',
      waterPay: 'section=вода&tab=payments&property=<id> → AdminUtilityFinanceWorkplace pay popup',
      elBalance: 'get_electricity_balance',
      elReadings: 'meter_readings (day/night) + electricity_meters via pairElectricityReadings',
      elPay: 'section=электроэнергия&tab=payments&property=<id> → pay popup',
      discrepancy:
        'Card previously filtered meter_readings (legacy); water module data lives in water_meters/water_readings — №1 60805740 277→300 on 2026-11-20 was invisible',
    },
    screenshots: {
      water1440: shotWater,
      water390: shotWater390,
      el1440: shotEl,
      el390: shotEl390,
    },
  };
  fs.writeFileSync(path.join(OUT, 'apts-water-el-tabs-ui-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));

  const failed = Object.entries(checks).filter(
    ([k, v]) => v !== true && k !== 'discrepancyCause' && k !== 'elTextSample',
  );
  if (failed.length) {
    console.error('FAILED', failed);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
