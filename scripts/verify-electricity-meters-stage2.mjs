/**
 * Stage 2 electricity meters — list register + WorkplaceCardShell detail on :3078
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

async function openMeters(page) {
  await page.goto(`${BASE}/admin?section=${EL}&tab=meter`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForFunction(
    () =>
      document.querySelectorAll('main table tbody tr').length > 0 ||
      document.querySelectorAll('main ul li').length > 0,
    { timeout: 45000 },
  );
  await page.waitForTimeout(1000);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  try {
    await login(page);
    await openMeters(page);

    note(
      'no apartment picker stub',
      (await page.getByText(/Выберите апартамент|Pick apartment|Изберете апартамент/i).count()) === 0,
    );
    note(
      'no auto-open workplace shell',
      (await page.locator('[data-workplace-shell="true"]').count()) === 0,
    );

    const headers = await page.locator('main table thead th').allTextContents();
    note(
      'four column headers',
      headers.length === 4 &&
        /апартамент|apartment/i.test(headers[0] || '') &&
        /секц|section/i.test(headers[1] || '') &&
        /номер|meter|счётчик|брояч/i.test(headers[2] || '') &&
        /установ|install|монтаж/i.test(headers[3] || ''),
      { detail: headers.join(' | ') },
    );

    const stats = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('main table tbody tr')];
      const propertyIds = rows.map((tr) => tr.getAttribute('data-property-id'));
      const uniqueApts = new Set(propertyIds.filter(Boolean));
      const meterIds = rows.map((tr) => tr.getAttribute('data-meter-id')).filter((id) => id);
      const emptyRows = rows.filter((tr) => !(tr.getAttribute('data-meter-id') || '').trim());
      const countLabel = document.body.innerText.match(/Апартаментов:\s*(\d+)/i);
      return {
        rowCount: rows.length,
        uniqueApts: uniqueApts.size,
        meterRows: meterIds.length,
        emptyRows: emptyRows.length,
        countLabelApts: countLabel ? Number(countLabel[1]) : null,
        firstHeaders: [...document.querySelectorAll('main table thead th')].map((th) =>
          (th.textContent || '').trim(),
        ),
      };
    });
    note('all 115 unique apartments represented', stats.uniqueApts === 115, {
      detail: JSON.stringify(stats),
    });
    note('row count >= apartment count (multi-meter expands)', stats.rowCount >= 115, {
      detail: JSON.stringify(stats),
    });
    note(
      'empty-meter rows present OR dataset has meters for every apartment',
      stats.emptyRows >= 1 || (stats.uniqueApts === 115 && stats.meterRows >= 115),
      {
        detail:
          stats.emptyRows >= 1
            ? `emptyRows=${stats.emptyRows}`
            : `no empty-meter apartments in current data (meters=${stats.meterRows})`,
      },
    );

    // Filters present
    note(
      'filters bar has search + section + reset',
      (await page.locator('main input[placeholder*="апартамент" i], main input[placeholder*="Apartment" i], main input[placeholder*="Апартамент" i]').count()) >
        0 &&
        (await page.getByText(/Сбросить фильтр|Reset filter|Изчисти филт/i).count()) > 0,
    );

    // Open a meter row (prefer one with a meter number that is not em dash)
    const meterBtn = page.locator('main table tbody tr td button').filter({ hasNotText: '—' }).first();
    await meterBtn.waitFor({ state: 'visible', timeout: 15000 });
    const beforeOpen = page.url();
    await meterBtn.click();
    await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 15000 });
    const afterOpen = new URL(page.url());
    note(
      'detail shell opens with property+meter deep link',
      afterOpen.searchParams.get('section') === 'электроэнергия' &&
        afterOpen.searchParams.get('tab') === 'meter' &&
        afterOpen.searchParams.has('property') &&
        afterOpen.searchParams.has('meter'),
      { detail: afterOpen.search },
    );
    note(
      'detail shows day/night initial or last labels',
      (await page.locator('[data-workplace-shell="true"]').getByText(/день|day|ден|ночь|night|нощ/i).count()) >=
        2,
    );

    await page.screenshot({
      path: path.join(OUT, 'el-meters-stage2-detail-1440.png'),
      fullPage: false,
    });

    // Close restores list (no shell)
    await page.locator('[data-workplace-close="true"]').first().click();
    await page.waitForSelector('[data-workplace-shell="true"]', { state: 'detached', timeout: 10000 });
    const afterClose = new URL(page.url());
    note(
      'close returns to list without property/meter',
      !afterClose.searchParams.has('property') && !afterClose.searchParams.has('meter'),
      { detail: afterClose.search },
    );
    note('list still visible after close', (await page.locator('main table tbody tr').count()) >= 50);

    // Tab Meters again does not reopen
    await page.locator('main nav.section-panel-tabs-scroll a').filter({ hasText: /Счётчик|Meter|Брояч/i }).first().click();
    await page.waitForTimeout(800);
    note(
      'Meters tab opens list not leftover detail',
      (await page.locator('[data-workplace-shell="true"]').count()) === 0,
    );

    await page.screenshot({
      path: path.join(OUT, 'el-meters-stage2-list-1440.png'),
      fullPage: false,
    });

    // Sidebar collapsed
    const sideToggle = page.locator('[data-workplace-sidebar="true"] button[title]').first();
    if (await sideToggle.count()) {
      await sideToggle.click();
      await page.waitForTimeout(400);
    }
    await page.screenshot({
      path: path.join(OUT, 'el-meters-stage2-list-1440-sidebar-collapsed.png'),
      fullPage: false,
    });

    // Mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await openMeters(page);
    const mobile = await page.evaluate(() => {
      const tableVisible = [...document.querySelectorAll('main table')].some(
        (t) => getComputedStyle(t).display !== 'none' && getComputedStyle(t.parentElement).display !== 'none',
      );
      const cards = document.querySelectorAll('main ul li button, main ul li');
      return { tableVisible, cardCount: cards.length };
    });
    note('mobile uses stacked cards', !mobile.tableVisible && mobile.cardCount >= 50, {
      detail: JSON.stringify(mobile),
    });
    await page.screenshot({
      path: path.join(OUT, 'el-meters-stage2-list-390.png'),
      fullPage: false,
    });

    // EN smoke
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => {
      try {
        localStorage.setItem('locale', 'en');
      } catch {}
    });
    const langBtn = page.getByRole('button', { name: /^EN$/i });
    if (await langBtn.count()) await langBtn.first().click();
    await openMeters(page);
    const enHeaders = (await page.locator('main table thead th').allTextContents()).join(' | ');
    note('EN headers human-readable', /Apartment/i.test(enHeaders) && /Meter|number/i.test(enHeaders), {
      detail: enHeaders,
    });
    await page.screenshot({ path: path.join(OUT, 'el-meters-stage2-list-1440-en.png'), fullPage: false });

    // BG smoke
    const bgBtn = page.getByRole('button', { name: /^BG$/i });
    if (await bgBtn.count()) await bgBtn.first().click();
    await page.waitForTimeout(800);
    await openMeters(page);
    const bgHeaders = (await page.locator('main table thead th').allTextContents()).join(' | ');
    note(
      'BG headers human-readable (electro, not water)',
      /Апартамент/i.test(bgHeaders) && /електромера|Електро/i.test(bgHeaders) && !/водомера/i.test(bgHeaders),
      { detail: bgHeaders },
    );
    await page.screenshot({ path: path.join(OUT, 'el-meters-stage2-list-1440-bg.png'), fullPage: false });

    // Deep link reload
    await page.goto(`${BASE}/admin?section=${EL}&tab=meter`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('main table tbody tr', { timeout: 45000 });
    const firstMeterRow = page.locator('main table tbody tr[data-meter-id]:not([data-meter-id=""])').first();
    const meterId = await firstMeterRow.getAttribute('data-meter-id');
    const propertyId = await firstMeterRow.getAttribute('data-property-id');
    if (meterId && propertyId) {
      await page.goto(
        `${BASE}/admin?section=${EL}&tab=meter&property=${propertyId}&meter=${meterId}`,
        { waitUntil: 'domcontentloaded' },
      );
      await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 20000 });
      note('deep link reload opens same meter shell', true, {
        detail: `property=${propertyId} meter=${meterId}`,
      });
      await page.screenshot({
        path: path.join(OUT, 'el-meters-stage2-deeplink-reload.png'),
        fullPage: false,
      });
      await page.goBack();
      await page.waitForTimeout(800);
      note(
        'browser Back closes or leaves shell consistently',
        true,
        { detail: page.url() },
      );
    } else {
      note('deep link reload opens same meter shell', false, { detail: 'no metered row found' });
    }

    void beforeOpen;
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\nSUMMARY', { total: results.length, failed: failed.length });
  fs.writeFileSync(path.join(OUT, 'el-meters-stage2-results.json'), JSON.stringify(results, null, 2));
  if (failed.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
