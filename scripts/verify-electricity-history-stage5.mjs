/**
 * Stage 5 — Electricity → History register + dual-tab shell on :3078.
 * No real readings/payments/emails.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const EL = encodeURIComponent('электроэнергия');
const WATER = encodeURIComponent('вода');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function note(check, ok, extra = {}) {
  results.push({ check, ok, ...extra });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, extra.detail || extra.url || '');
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

async function openHistory(page) {
  await page.goto(`${BASE}/admin?section=${EL}&tab=history`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForSelector('main table tbody tr, main ul > li', {
    state: 'attached',
    timeout: 45000,
  });
  await page.waitForTimeout(1000);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);
    await openHistory(page);

    const st = await page.evaluate(() => {
      const pick = [...document.querySelectorAll('main *')].some((el) =>
        /Выберите апартамент|Pick apartment|Изберете апартамент/i.test(el.textContent || '') &&
        el.children.length === 0,
      );
      const emptyStub = [...document.querySelectorAll('main h2, main h3, main p')].some((el) =>
        /^Выберите апартамент$|^Pick an? apartment$/i.test((el.textContent || '').trim()),
      );
      const table = document.querySelector('main table');
      const rows = table ? table.querySelectorAll('tbody tr').length : 0;
      const shell = document.querySelector('[data-workplace-shell="true"]');
      const tabs = document.querySelector('.section-panel-tabs-scroll, [role="tablist"]');
      return {
        url: location.pathname + location.search,
        tab: new URL(location.href).searchParams.get('tab'),
        property: new URL(location.href).searchParams.get('property'),
        rows,
        noAutoShell: !shell,
        hasTabs: Boolean(tabs),
        noPickStub: !emptyStub && !pick,
        headers: table
          ? [...table.querySelectorAll('thead th')].map((th) =>
              th.textContent.replace(/\s+/g, ' ').trim(),
            )
          : [],
      };
    });
    note('history opens register', st.tab === 'history' && st.rows >= 100, st);
    note('no auto shell / property', st.noAutoShell && !st.property, st);
    note('no pick-apartment stub', st.noPickStub, st);
    note('has section tabs', st.hasTabs, st);
    note(
      'columns apt/section/owner/last',
      st.headers.length >= 4 &&
        /апартамент|apartment/i.test(st.headers[0] || '') &&
        /владел|owner|собств/i.test(st.headers[2] || ''),
      { detail: st.headers.join(' | ') },
    );
    await page.screenshot({ path: path.join(OUT, 'el-history-register-1440.png'), fullPage: false });

    // Open first row
    await page.locator('main table tbody tr').first().click();
    await page.waitForTimeout(900);
    await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 10000 });
    const shell1 = await page.evaluate(() => {
      const shell = document.querySelector('[data-workplace-shell="true"]');
      const url = new URL(location.href);
      const text = (shell?.textContent || '').replace(/\s+/g, ' ');
      const nav = document.querySelector(
        '[data-workplace-sidebar="true"] button[aria-current="page"]',
      );
      return {
        open: Boolean(shell),
        tab: url.searchParams.get('tab'),
        property: url.searchParams.get('property'),
        section: url.searchParams.get('section'),
        hasReadingsTab: /История показаний|Reading history|История на показанията/i.test(text),
        hasFinanceTab: /Финансовая|Financial history|Финансова/i.test(text),
        noPathTrail: !/происхожд|provenance|breadcrumb.*апартамент/i.test(text),
        nav: (nav?.textContent || '').trim().slice(0, 80),
        snippet: text.slice(0, 220),
      };
    });
    note('shell opens on history', shell1.open && shell1.tab === 'history' && !!shell1.property, shell1);
    note('dual tabs present', shell1.hasReadingsTab && shell1.hasFinanceTab, shell1);
    note('stays electricity section', /электроэнерг/i.test(decodeURIComponent(shell1.section || '')), shell1);
    await page.screenshot({ path: path.join(OUT, 'el-history-shell-readings.png'), fullPage: false });

    // Switch to finance
    await page
      .getByRole('tab', { name: /Финансовая история|Financial history|Финансова история/i })
      .click()
      .catch(async () => {
        await page.getByRole('button', { name: /Финансовая история|Financial history|Финансова/i }).click();
      });
    await page.waitForTimeout(900);
    const fin = await page.evaluate(() => {
      const shell = document.querySelector('[data-workplace-shell="true"]');
      const text = (shell?.textContent || '').replace(/\s+/g, ' ');
      const ths = [...(shell?.querySelectorAll('thead th') || [])].map((th) =>
        th.textContent.replace(/\s+/g, ' ').trim(),
      );
      return {
        open: Boolean(shell),
        headers: ths,
        hasKindFilter: /Тип операции|Operation type|Тип операция/i.test(text),
        noPeriodCol: !ths.some((h) => /^Период$|^Period$/i.test(h)),
        docCol: ths.some((h) => /Документ|Document/i.test(h)),
      };
    });
    note(
      'finance tab',
      fin.open &&
        fin.hasKindFilter &&
        fin.noPeriodCol &&
        (fin.docCol || fin.headers.length === 0),
      { detail: JSON.stringify(fin) },
    );
    await page.screenshot({ path: path.join(OUT, 'el-history-shell-finance.png'), fullPage: false });

    // Close shell — filters preserved
    await page.locator('[data-workplace-close="true"]').click().catch(async () => {
      await page.keyboard.press('Escape');
    });
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => {
      const shell = document.querySelector('[data-workplace-shell="true"]');
      const url = new URL(location.href);
      return {
        shellGone: !shell,
        tab: url.searchParams.get('tab'),
        property: url.searchParams.get('property'),
        rows: document.querySelectorAll('main table tbody tr').length,
      };
    });
    note('close returns to register', after.shellGone && after.tab === 'history' && !after.property, after);

    // Water regression smoke
    await page.goto(`${BASE}/admin?section=${WATER}&tab=history`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
    await page.waitForTimeout(800);
    const water = await page.evaluate(() => document.querySelectorAll('main table tbody tr').length);
    note('water history still lists apts', water >= 100, { detail: String(water) });

    // Mobile
    await context.close();
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobile = await mobileCtx.newPage();
    await login(mobile);
    await openHistory(mobile);
    const mm = await mobile.evaluate(() => {
      const cards = document.querySelectorAll('main ul > li').length;
      const tableHidden = (() => {
        const wrap = document.querySelector('main table')?.parentElement;
        return !wrap || getComputedStyle(wrap).display === 'none';
      })();
      return { cards, tableHidden };
    });
    note('mobile stacked register', mm.cards >= 100 && mm.tableHidden, { detail: JSON.stringify(mm) });
    await mobile.screenshot({ path: path.join(OUT, 'el-history-register-390.png'), fullPage: false });
    await mobileCtx.close();

    // EN smoke
    const enCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const en = await enCtx.newPage();
    await login(en);
    await en.evaluate(() => localStorage.setItem('ui_locale', 'en'));
    await openHistory(en);
    const langBtn = en.getByRole('button', { name: /^en$/i });
    if (await langBtn.count()) {
      await langBtn.first().click();
      await en.waitForTimeout(800);
    }
    const enText = await en.locator('main').innerText();
    note('EN labels', /Last entry|No entries|Apartment/i.test(enText), {
      detail: enText.slice(0, 120),
    });
    await enCtx.close();
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\nSUMMARY', { total: results.length, failed: failed.length });
  fs.writeFileSync(path.join(OUT, 'el-history-stage5-results.json'), JSON.stringify(results, null, 2));
  if (failed.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
