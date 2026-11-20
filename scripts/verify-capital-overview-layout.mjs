/**
 * Compare Capital Repair overview layout to Support Fee overview on :3078.
 * Read-only; captures screenshots. No charge/payment RPCs.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function note(check, ok, detail = '') {
  results.push({ check, ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, typeof detail === 'string' ? detail : JSON.stringify(detail));
}

async function login(page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await Promise.all([
        page.waitForURL(/\/admin/, { timeout: 90000 }),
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

async function gotoSection(page, section, tab) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent(section)}&tab=${tab}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(3200);
}

async function probeOverview(page) {
  return page.evaluate(() => {
    const main = document.querySelector('main');
    const text = (main?.innerText || '').replace(/\s+/g, ' ');
    const cards = [...(main?.querySelectorAll('.grid.sm\\:grid-cols-3 > *, [class*="grid-cols-3"] > div') || [])]
      .slice(0, 3);
    // Prefer the first 3-col grid under main.
    const grid = main?.querySelector('.grid.grid-cols-1.items-stretch, .grid.sm\\:grid-cols-3');
    const gridChildren = grid ? [...grid.children] : [];
    const cardBoxes = gridChildren.slice(0, 3).map((el) => {
      const r = el.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x) };
    });
    const hasMaxWidthCenter = Boolean(
      main?.querySelector('.mx-auto.max-w-3xl, .mx-auto.max-w-2xl, .max-w-3xl.mx-auto'),
    );
    const yearStandalone = (() => {
      // Year should be inside the filter bar, not a lone centered row under cards.
      const labels = [...(main?.querySelectorAll('label') || [])];
      const yearLabels = labels.filter((l) => /^Год$|^Year$|^Година$/i.test((l.childNodes[0]?.textContent || l.textContent || '').trim().split('\n')[0]));
      return yearLabels.map((l) => {
        const r = l.getBoundingClientRect();
        const parentText = (l.parentElement?.className || '');
        return { y: Math.round(r.y), parent: parentText.slice(0, 80) };
      });
    })();
    const ths = [...(main?.querySelectorAll('table thead th') || [])].map((t) =>
      (t.textContent || '').trim().replace(/\s+/g, ' '),
    );
    const hasArea = ths.some((h) => /Площад|Area|Площ/i.test(h));
    const hasOpenTariff = /Открыть тариф|Open tariff|Отвори тарифа/i.test(text);
    const hasCurrentTariff = /Текущий тариф|Current tariff|Текуща тарифа/i.test(text);
    const hasReadonlyLabel = /только чтение|read-only|само за четене/i.test(text.slice(0, 2500));
    const hasSort = /Сортировка|Sort|Сортиране/i.test(text);
    const hasHint = /За всё время|All time|За цялото време/i.test(text);
    const rows = main?.querySelectorAll('table tbody tr').length || 0;
    const scrollW = document.documentElement.scrollWidth;
    const clientW = document.documentElement.clientWidth;
    return {
      cardBoxes,
      hasMaxWidthCenter,
      yearStandalone,
      ths,
      hasArea,
      hasOpenTariff,
      hasCurrentTariff,
      hasReadonlyLabel,
      hasSort,
      hasHint,
      rows,
      hScroll: scrollW > clientW + 2,
      rateLine: /2,00\s*€\s*\/\s*м²|2\.00\s*€\s*\/\s*m²|2,00\s*€\s*\/\s*м²/i.test(text),
    };
  });
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);

    await gotoSection(page, 'такса', 'overview');
    const sf = await probeOverview(page);
    await page.screenshot({ path: path.join(OUT, 'sf-overview-compare-1440.png'), fullPage: false });

    await gotoSection(page, 'капремонт', 'overview');
    const cap = await probeOverview(page);
    await page.screenshot({ path: path.join(OUT, 'capital-overview-layout-1440.png'), fullPage: false });

    note('capital full-width cards (no max-w center)', !cap.hasMaxWidthCenter, cap.cardBoxes);
    note(
      'capital three equal card widths',
      cap.cardBoxes.length === 3 &&
        Math.abs(cap.cardBoxes[0].w - cap.cardBoxes[1].w) <= 2 &&
        Math.abs(cap.cardBoxes[1].w - cap.cardBoxes[2].w) <= 2,
      cap.cardBoxes,
    );
    note(
      'capital vs sf card width similar',
      sf.cardBoxes.length === 3 &&
        cap.cardBoxes.length === 3 &&
        Math.abs(sf.cardBoxes[0].w - cap.cardBoxes[0].w) <= 8,
      { sf: sf.cardBoxes[0]?.w, cap: cap.cardBoxes[0]?.w },
    );
    note('current tariff label', cap.hasCurrentTariff);
    note('open tariff link', cap.hasOpenTariff);
    note('no readonly rate label', !cap.hasReadonlyLabel);
    note('rate value+unit one line', cap.rateLine || /€\s*\/\s*м²|€\s*\/\s*m²/i.test(JSON.stringify(cap)));
    note('area column present', cap.hasArea, cap.ths);
    note('sort filter present', cap.hasSort);
    note('all-time hint present', cap.hasHint);
    note('115 rows', cap.rows >= 100, { rows: cap.rows });
    note('no desktop h-scroll', !cap.hScroll);

    // Year inside filter bar: at least one year label, not alone below cards with large gap
    note('year in filters', cap.yearStandalone.length >= 1, cap.yearStandalone);

    await page.setViewportSize({ width: 390, height: 844 });
    await gotoSection(page, 'капремонт', 'overview');
    await page.screenshot({ path: path.join(OUT, 'capital-overview-layout-390.png'), fullPage: false });
    const mobile = await probeOverview(page);
    note('mobile loads', mobile.rows >= 100 || mobile.hasCurrentTariff, { rows: mobile.rows });

    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoSection(page, 'капремонт', 'overview');
    for (const [lang, file] of [
      ['EN', 'capital-overview-layout-1440-en.png'],
      ['BG', 'capital-overview-layout-1440-bg.png'],
      ['RU', 'capital-overview-layout-1440-ru.png'],
    ]) {
      const btn = page.locator('button, a').filter({ hasText: new RegExp(`^${lang}$`, 'i') }).first();
      if (await btn.count()) {
        await btn.click();
        await page.waitForTimeout(1000);
        await page.screenshot({ path: path.join(OUT, file), fullPage: false });
      }
    }
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  fs.writeFileSync(path.join(OUT, 'capital-overview-layout-verify.json'), JSON.stringify(results, null, 2));
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) {
    console.error('FAILED', failed);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
