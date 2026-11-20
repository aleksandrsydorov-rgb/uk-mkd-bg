/**
 * Property Book registry single-panel layout accept on :3078.
 * Read-only — no import / invite / owner mutations.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const SECTION = encodeURIComponent('книга');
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

async function gotoBook(page) {
  await page.goto(`${BASE}/admin?section=${SECTION}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(3200);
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
    await gotoBook(page);

    const layout = await page.evaluate(() => {
      const work = document.querySelector('[data-workplace-work-area="true"]') || document.querySelector('main');
      const body = (work?.innerText || '').replace(/\s+/g, ' ');
      const invitesVisible = /Приглашения в кабинеты|Cabinet invitations|Покани към кабинети/i.test(body);
      const textImport = [...(work?.querySelectorAll('button') || [])].some((b) =>
        /^(Импорт из Excel|Excel import|Импорт от Excel)$/i.test((b.textContent || '').trim()),
      );
      const shown = /Показано:\s*115\s*из\s*115|Shown:\s*115\s*of\s*115|Показани:\s*115\s*от\s*115/i.test(
        body,
      );
      const importBtn = [...(work?.querySelectorAll('button[aria-label]') || [])].find((b) =>
        /Импорт|Excel import|Excel/i.test(b.getAttribute('aria-label') || ''),
      );
      const refreshBtn = [...(work?.querySelectorAll('button[aria-label]') || [])].find((b) =>
        /Обновить|Refresh|Обнови/i.test(b.getAttribute('aria-label') || ''),
      );
      const resetBtn = [...(work?.querySelectorAll('button') || [])].find((b) =>
        /Сбросить фильтры|Reset filters|Нулирай/i.test(b.textContent || ''),
      );
      const shownEl = [...(work?.querySelectorAll('p, span, div') || [])].find((el) =>
        /Показано:\s*\d+\s*из\s*\d+|Shown:\s*\d+\s*of\s*\d+/i.test((el.textContent || '').trim()) &&
        (el.textContent || '').trim().length < 40,
      );
      const panel =
        importBtn?.closest('section') ||
        resetBtn?.closest('section') ||
        work?.querySelector('section');
      const table = panel?.querySelector('table');
      const filterInPanel = Boolean(panel && resetBtn && panel.contains(resetBtn));
      const tableInPanel = Boolean(panel && table && panel.contains(table));
      const iconSizes = [importBtn, refreshBtn].filter(Boolean).map((b) => {
        const r = b.getBoundingClientRect();
        return { w: Math.round(r.width), h: Math.round(r.height), label: b.getAttribute('aria-label') };
      });
      const orderOk = (() => {
        if (!resetBtn || !shownEl || !importBtn) return false;
        const rr = resetBtn.getBoundingClientRect();
        const sr = shownEl.getBoundingClientRect();
        const ir = importBtn.getBoundingClientRect();
        // same band vertically; reset left of shown; shown left of import (or equal band)
        const sameBand = Math.abs(rr.top - sr.top) < 48 && Math.abs(sr.top - ir.top) < 48;
        return sameBand && rr.left <= sr.left + 8 && sr.left <= ir.left + 8;
      })();
      const importRight = (() => {
        if (!panel || !importBtn || !refreshBtn) return false;
        const pr = panel.getBoundingClientRect();
        const ir = importBtn.getBoundingClientRect();
        const rr = refreshBtn.getBoundingClientRect();
        return ir.right > pr.right - 80 && rr.right > pr.right - 40;
      })();
      const nestedFilterCard = (() => {
        if (!panel) return false;
        const nested = [...panel.querySelectorAll('[class*="rounded"]')].filter((el) => {
          const c = el.className || '';
          return /bg-surface-secondary/.test(c) && /border/.test(c) && el.querySelector('input');
        });
        return nested.length > 0;
      })();
      const rows = panel?.querySelectorAll('table tbody tr').length || 0;
      return {
        invitesVisible,
        textImport,
        shown,
        filterInPanel,
        tableInPanel,
        orderOk,
        importRight,
        nestedFilterCard,
        iconSizes,
        rows,
        hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
      };
    });

    note('no_invites_button', !layout.invitesVisible);
    note('no_text_import_button', !layout.textImport);
    note('shown_115', layout.shown);
    note('single_panel_filters_and_table', layout.filterInPanel && layout.tableInPanel, layout);
    note('no_nested_filter_card', !layout.nestedFilterCard);
    note('counter_between_reset_and_icons', layout.orderOk, layout);
    note('icons_near_right_edge', layout.importRight);
    note(
      'icon_hit_ge_44',
      layout.iconSizes.length === 2 && layout.iconSizes.every((s) => s.w >= 44 && s.h >= 44),
      layout.iconSizes,
    );
    note('desktop_no_hscroll', !layout.hScroll);
    note('table_rows_115', layout.rows === 115, { rows: layout.rows });

    await snap(page, 'book-panel-desktop-1440.png');

    // Open first card briefly (no mutation)
    const firstRow = page.locator('table tbody tr').first();
    await firstRow.click();
    await page.waitForTimeout(900);
    const cardOpen = (await page.locator('[role="dialog"], [data-workplace-shell="true"]').count()) > 0;
    note('card_opens', cardOpen);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(700);
    const mobile = await page.evaluate(() => {
      const work = document.querySelector('[data-workplace-work-area="true"]') || document.querySelector('main');
      const body = work?.innerText || '';
      const icons = [...(work?.querySelectorAll('button[aria-label]') || [])].filter((b) => {
        const a = b.getAttribute('aria-label') || '';
        if (!/Импорт|Excel|Обновить|Refresh|Обнови/i.test(a)) return false;
        const r = b.getBoundingClientRect();
        return r.width >= 40 && r.height >= 40;
      });
      const shown = /Показано:\s*\d+|Shown:\s*\d+|Показани:\s*\d+/i.test(body);
      const invites = /Приглашения в кабинеты|Cabinet invitations|Покани към кабинети/i.test(body);
      return {
        hScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        iconCount: icons.length,
        shown,
        invites,
      };
    });
    note('mobile_no_hscroll', !mobile.hScroll, mobile);
    note('mobile_icons_and_count', mobile.iconCount >= 2 && mobile.shown && !mobile.invites, mobile);
    await snap(page, 'book-panel-mobile-390.png');

    const report = {
      sha,
      base: BASE,
      at: new Date().toISOString(),
      results,
      failed: results.filter((r) => !r.ok).map((r) => r.check),
    };
    fs.writeFileSync(path.join(OUT, 'book-panel-layout-verify.json'), JSON.stringify(report, null, 2));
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
