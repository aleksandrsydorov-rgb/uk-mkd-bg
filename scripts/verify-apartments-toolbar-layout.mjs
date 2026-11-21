/**
 * Apartments registry top toolbar layout accept on :3078.
 * Read-only — no create/export side effects beyond UI open (exports may download; we only click if needed for layout).
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const SECTION = encodeURIComponent('квартиры');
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
      await page.waitForTimeout(800);
      if (/\/admin/.test(page.url())) {
        await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 30000 });
        return;
      }
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
      await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 60000 });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(1500);
    }
  }
}

async function gotoApts(page) {
  await page.goto(`${BASE}/admin?section=${SECTION}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(3000);
}

async function snap(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function main() {
  const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);
    await gotoApts(page);

    const layout = await page.evaluate(() => {
      const work = document.querySelector('[data-workplace-work-area="true"]') || document.querySelector('main');
      const h1 = work?.querySelector('h1');
      const filterBar = [...(work?.querySelectorAll('div') || [])].find((el) =>
        /Сбросить фильтры|Reset filters|Нулирай филтрите/i.test(el.textContent || '') &&
        el.querySelector('input[type="search"], input[type="text"]'),
      );
      const more = [...(work?.querySelectorAll('summary') || [])].find((s) =>
        /Ещё фильтры|More filters|Още филтри/i.test(s.textContent || ''),
      );
      const add = work?.querySelector('button[aria-label*="апартамент"], button[aria-label*="apartment"], button[aria-label*="апартамент" i], button[aria-label*="Apartment" i], button[aria-label*="Добавить"], button[aria-label*="Add apartment"], button[aria-label*="Добави"]');
      const csv = [...(work?.querySelectorAll('button[aria-label]') || [])].find((b) =>
        /CSV|Excel/i.test(b.getAttribute('aria-label') || ''),
      );
      const pdf = [...(work?.querySelectorAll('button[aria-label]') || [])].find((b) =>
        /PDF/i.test(b.getAttribute('aria-label') || ''),
      );
      const shownInMore = more
        ? /Показано:\s*\d+\s*из\s*\d+|Shown:\s*\d+\s*of\s*\d+|Показани:\s*\d+\s*от\s*\d+/i.test(
            more.textContent || '',
          )
        : false;
      const textAddBtn = [...(work?.querySelectorAll('button') || [])].some((b) =>
        /^\+?\s*(Добавить апартамент|Add apartment|Добави апартамент)\s*$/i.test(
          (b.textContent || '').trim(),
        ),
      );
      const gap = (() => {
        if (!h1 || !filterBar) return null;
        const hr = h1.getBoundingClientRect();
        const fr = filterBar.getBoundingClientRect();
        return Math.round(fr.top - hr.bottom);
      })();
      const visibleActionBtns = [...(work?.querySelectorAll('button[aria-label]') || [])].filter((b) => {
        const a = b.getAttribute('aria-label') || '';
        if (!/CSV|Excel|PDF|апартамент|apartment|Apartments|Добавить|Add apartment|Добави/i.test(a)) return false;
        const r = b.getBoundingClientRect();
        return r.width >= 40 && r.height >= 40;
      });
      const iconSizes = visibleActionBtns.map((b) => {
        const r = b.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), label: b.getAttribute('aria-label') };
      });
      const hScroll = document.documentElement.scrollWidth > document.documentElement.clientWidth + 2;
      const body = (work?.innerText || '').replace(/\s+/g, ' ');
      const shown115 = /Показано:\s*115\s*из\s*115|Shown:\s*115\s*of\s*115/i.test(body);
      return {
        shownInMore,
        textAddBtn,
        gap,
        iconSizes,
        hScroll,
        shown115,
        hasCsv: Boolean(csv),
        hasPdf: Boolean(pdf),
        hasAdd: Boolean(add),
        addInFilterBar: Boolean(filterBar && add && filterBar.contains(add)),
      };
    });

    note('shown_in_more_filters_row', layout.shownInMore, layout);
    note('no_text_add_button', !layout.textAddBtn);
    note('icons_present', layout.hasAdd && layout.hasCsv && layout.hasPdf);
    note('add_icon_in_filter_bar', layout.addInFilterBar);
    note(
      'icon_hit_area_ge_44',
      layout.iconSizes.length >= 2 && layout.iconSizes.every((s) => s.w >= 44 && s.h >= 44),
      layout.iconSizes,
    );
    note('desktop_no_hscroll', !layout.hScroll);
    note('count_115', layout.shown115);
    note('gap_header_to_filters_compact', layout.gap != null && layout.gap < 80, { gap: layout.gap });

    // Expand more filters — count must remain in summary
    const moreSummary = page.locator('summary').filter({ hasText: /Ещё фильтры|More filters|Още филтри/i }).first();
    const moreOpen = await moreSummary.evaluate((el) => el.parentElement?.hasAttribute('open') === true);
    if (!moreOpen) await moreSummary.click();
    await page.waitForTimeout(400);
    const stillShown = await moreSummary.evaluate((el) =>
      /Показано:\s*\d+|Shown:\s*\d+|Показани:\s*\d+/i.test(el.textContent || ''),
    );
    note('shown_visible_when_more_open', stillShown);
    await snap(page, 'apts-toolbar-desktop-1440-more-open.png');
    // Collapse for main accept shot matching visual
    await moreSummary.click();
    await page.waitForTimeout(350);
    await snap(page, 'apts-toolbar-desktop-1440.png');

    // Mobile 390
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(700);
    const mobile = await page.evaluate(() => {
      const work = document.querySelector('[data-workplace-work-area="true"]') || document.querySelector('main');
      const icons = [...(work?.querySelectorAll('button[aria-label]') || [])].filter((b) => {
        const a = b.getAttribute('aria-label') || '';
        return /CSV|Excel|PDF|апартамент|apartment|апартамент|Добавить|Add apartment|Добави/i.test(a);
      });
      const search = work?.querySelector('input');
      let overlap = false;
      if (search && icons.length) {
        const sr = search.getBoundingClientRect();
        for (const ic of icons) {
          const ir = ic.getBoundingClientRect();
          const hit =
            ir.left < sr.right - 2 && ir.right > sr.left + 2 && ir.top < sr.bottom - 2 && ir.bottom > sr.top + 2;
          if (hit) overlap = true;
        }
      }
      return {
        hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        overlap,
        iconCount: icons.length,
        shown: /Показано:\s*\d+|Shown:\s*\d+|Показани:\s*\d+/i.test(work?.innerText || ''),
      };
    });
    note('mobile_390_no_hscroll', !mobile.hScroll, mobile);
    note('mobile_icons_no_overlap_search', !mobile.overlap, mobile);
    note('mobile_shown_visible', mobile.shown);
    await snap(page, 'apts-toolbar-mobile-390.png');

    const report = {
      sha,
      base: BASE,
      at: new Date().toISOString(),
      results,
      failed: results.filter((r) => !r.ok).map((r) => r.check),
    };
    fs.writeFileSync(path.join(OUT, 'apts-toolbar-layout-verify.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (report.failed.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
