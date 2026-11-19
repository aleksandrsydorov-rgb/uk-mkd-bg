/**
 * Stage 3 electricity readings — register + submit shell on :3078 (no real submit writes).
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const EL = encodeURIComponent('электроэнергия');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function note(check, ok, extra = {}) {
  results.push({ check, ok, ...extra });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, extra.detail || '');
}

async function login(page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await Promise.all([
        page.waitForURL(/\/admin/, { timeout: 60000 }),
        page.locator('button[type="submit"]').first().click(),
      ]);
      await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 60000 });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(1500);
    }
  }
}

async function openReadings(page) {
  await page.goto(`${BASE}/admin?section=${EL}&tab=readings`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForFunction(
    () =>
      document.querySelectorAll('main table tbody tr').length > 0 ||
      document.querySelectorAll('main ul li').length > 0,
    { timeout: 60000 },
  );
  await page.waitForTimeout(800);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  // Block real submit RPC writes — UI stage only.
  await page.route('**/rest/v1/rpc/submit_electricity_reading**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([]),
    });
  });

  try {
    await login(page);
    await openReadings(page);

    note(
      'no apartment picker stub',
      (await page.getByText(/Выберите апартамент|Pick apartment|Изберете апартамент/i).count()) === 0,
    );
    note(
      'no auto-open submit/detail shell',
      (await page.locator('[data-workplace-shell="true"]').count()) === 0,
    );

    const headers = await page.locator('main table thead th').allTextContents();
    const flat = headers.map((h) => h.replace(/\s+/g, ' ').trim());
    note(
      'register has day/night previous+current headers',
      flat.some((h) => /предыдущ|previous|предишн/i.test(h) && /день|day|ден/i.test(h)) &&
        flat.some((h) => /текущ|current|текущ/i.test(h) && /ночь|night|нощ/i.test(h)),
      { detail: flat.join(' || ') },
    );

    const stats = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('main table tbody tr')];
      const apts = new Set(rows.map((r) => r.getAttribute('data-property-id')).filter(Boolean));
      const empty = rows.filter((r) => !(r.getAttribute('data-meter-id') || '').trim());
      const multi = [...apts].filter(
        (id) => rows.filter((r) => r.getAttribute('data-property-id') === id).length > 1,
      );
      return { rows: rows.length, apts: apts.size, empty: empty.length, multi: multi.length };
    });
    note('all 115 apartments represented', stats.apts === 115, { detail: JSON.stringify(stats) });
    note('row count >= apartments', stats.rows >= 115, { detail: JSON.stringify(stats) });

    // Toolbar submit opens shell without writing
    await page.getByRole('button', { name: /Передать показания|Submit reading|Предай показания/i }).first().click();
    await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 15000 });
    note(
      'toolbar submit opens form shell with erForm',
      new URL(page.url()).searchParams.get('erForm') === '1' &&
        new URL(page.url()).searchParams.get('tab') === 'readings',
      { detail: page.url() },
    );
    await page.screenshot({ path: path.join(OUT, 'el-readings-stage3-form-1440.png'), fullPage: false });

    // Cancel keeps filters (none) and closes
    await page.locator('[data-workplace-close="true"]').first().click();
    await page.waitForSelector('[data-workplace-shell="true"]', { state: 'detached', timeout: 10000 });
    note('close clears erForm', !new URL(page.url()).searchParams.has('erForm'), {
      detail: page.url(),
    });

    // Row submit button does not open detail shell first
    const rowBtn = page
      .locator('main table tbody tr td button')
      .filter({ hasText: /Передать показания|Submit reading|Предай показания/i })
      .first();
    await rowBtn.click();
    await page.waitForTimeout(600);
    const modalOpen = (await page.locator('[role="dialog"], [data-admin-modal="true"]').count()) > 0
      || (await page.getByText(/Отмена|Cancel|Отказ/i).count()) > 0;
    note('row submit opens form (modal/shell)', modalOpen, { detail: page.url() });
    await page.screenshot({ path: path.join(OUT, 'el-readings-stage3-row-form-1440.png'), fullPage: false });
    // Close modal (dirty-guard may intercept Cancel — prefer close control / Escape)
    const modalClose = page.locator('[data-admin-modal-close="true"], [data-workplace-close="true"]').first();
    if (await modalClose.count()) {
      await modalClose.click({ force: true });
    } else {
      await page.keyboard.press('Escape');
    }
    // If discard confirm appears, confirm leave
    const leave = page.getByRole('button', { name: /уйти|Leave|напусни|без сохранения/i }).first();
    if (await leave.isVisible().catch(() => false)) await leave.click();
    await page.waitForTimeout(600);
    // Ensure overlay gone before continuing
    await page.locator('[data-admin-modal-overlay="true"]').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});

    await page.screenshot({ path: path.join(OUT, 'el-readings-stage3-list-1440.png'), fullPage: false });

    // Tab switch does not reopen form
    await page.locator('main nav.section-panel-tabs-scroll a').filter({ hasText: /Обзор|Overview|Преглед/i }).first().click();
    await page.waitForTimeout(600);
    await page.locator('main nav.section-panel-tabs-scroll a').filter({ hasText: /Показан|Reading|Показан/i }).first().click();
    await page.waitForTimeout(800);
    note(
      'tab switch opens list without leftover form',
      (await page.locator('[data-workplace-shell="true"]').count()) === 0 &&
        !new URL(page.url()).searchParams.has('erForm'),
      { detail: page.url() },
    );

    // Mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await openReadings(page);
    const mobile = await page.evaluate(() => {
      const tableHidden = [...document.querySelectorAll('main table')].every((t) => {
        const wrap = t.parentElement;
        return !wrap || getComputedStyle(wrap).display === 'none';
      });
      return {
        tableHidden,
        cards: document.querySelectorAll('main ul li').length,
      };
    });
    note('mobile stacked cards', mobile.tableHidden && mobile.cards >= 50, {
      detail: JSON.stringify(mobile),
    });
    await page.screenshot({ path: path.join(OUT, 'el-readings-stage3-list-390.png'), fullPage: false });

    // EN / BG
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const [lang, re] of [
      ['en', /Apartment|Previous|Day/i],
      ['bg', /Апартамент|Предишни|Ден/i],
    ]) {
      const btn = page.getByRole('button', { name: new RegExp(`^${lang}$`, 'i') });
      if (await btn.count()) await btn.first().click();
      await openReadings(page);
      const h = (await page.locator('main table thead th').allTextContents()).join(' ');
      note(`${lang} headers human`, re.test(h), { detail: h.slice(0, 200) });
      await page.screenshot({
        path: path.join(OUT, `el-readings-stage3-list-1440-${lang}.png`),
        fullPage: false,
      });
    }

    // Sidebar via left menu path already covered by URL; collapsed shot
    await page.goto(`${BASE}/admin?section=${EL}&tab=readings`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('main table tbody tr').length > 0, {
      timeout: 45000,
    });
    const sideToggle = page.locator('[data-workplace-sidebar="true"] button[title]').first();
    if (await sideToggle.count()) {
      await sideToggle.click();
      await page.waitForTimeout(400);
    }
    await page.screenshot({
      path: path.join(OUT, 'el-readings-stage3-list-1440-sidebar-collapsed.png'),
      fullPage: false,
    });
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\nSUMMARY', { total: results.length, failed: failed.length });
  fs.writeFileSync(path.join(OUT, 'el-readings-stage3-results.json'), JSON.stringify(results, null, 2));
  if (failed.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
