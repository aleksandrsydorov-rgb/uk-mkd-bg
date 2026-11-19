/**
 * :3078 — «Submit readings» is a shared ClipboardPen IconButton on water + electricity.
 * Does not create real readings.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const WATER = encodeURIComponent('вода');
const EL = encodeURIComponent('электроэнергия');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const LABELS = ['Передать показания', 'Submit readings', 'Предай показания', 'Submit reading'];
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

async function measure(page) {
  return page.evaluate((labels) => {
    const isVisible = (el) => {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const all = [...document.querySelectorAll('main button[aria-label]')].filter((b) =>
      labels.includes(b.getAttribute('aria-label') || ''),
    );
    const btns = all.filter(isVisible);
    const textLeft = [...document.querySelectorAll('main table button, main ul button')].filter((b) => {
      if (!isVisible(b)) return false;
      const t = (b.textContent || '').replace(/\s+/g, ' ').trim();
      return /Передать показания|Submit reading|Предай показания/i.test(t);
    });
    const first = btns[0];
    const r = first?.getBoundingClientRect();
    return {
      visible: btns.length,
      all: all.length,
      textLeft: textLeft.length,
      label: first?.getAttribute('aria-label') || null,
      hitW: r ? Math.round(r.width) : null,
      hitH: r ? Math.round(r.height) : null,
      hasSvg: Boolean(first?.querySelector('svg')),
      visibleText: (first?.textContent || '').replace(/\s+/g, ' ').trim(),
    };
  }, LABELS);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);

    for (const [tag, url, shot] of [
      ['water', `/admin?section=${WATER}&tab=readings`, 'submit-icon-water-readings.png'],
      ['el', `/admin?section=${EL}&tab=readings`, 'submit-icon-el-readings.png'],
    ]) {
      await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('main table tbody tr, main ul > li', {
        state: 'attached',
        timeout: 45000,
      });
      await page.waitForTimeout(1000);
      const m = await measure(page);
      note(`${tag} icons present`, m.visible > 0, { detail: JSON.stringify(m) });
      note(`${tag} no leftover text in tables`, m.textLeft === 0, { detail: String(m.textLeft) });
      note(`${tag} hit ≥44`, m.hitW >= 44 && m.hitH >= 44, { detail: `${m.hitW}x${m.hitH}` });
      note(`${tag} svg`, m.hasSvg === true);
      note(`${tag} no visible label`, !m.visibleText, { detail: m.visibleText });
      await page.screenshot({ path: path.join(OUT, shot), fullPage: false });

      // Row icon opens submit UI (modal or shell) — no real post
      const rowIcon = page.getByRole('button', {
        name: /Передать показания|Submit readings|Предай показания/i,
      });
      // Prefer a table-row icon (not only toolbar); click second if count>1
      const n = await rowIcon.count();
      if (n > 1) await rowIcon.nth(1).click();
      else await rowIcon.first().click();
      await page.waitForTimeout(800);
      const opened = await page.evaluate(() => {
        const modal = document.querySelector('[data-admin-modal-overlay="true"]');
        const shell = document.querySelector('[data-workplace-card-shell="true"]');
        return Boolean(modal || shell);
      });
      note(`${tag} opens submit UI`, opened);
      await page.screenshot({ path: path.join(OUT, shot.replace('.png', '-open.png')), fullPage: false });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      const leave = page.getByRole('button', { name: /выйти без|leave without|изход без/i });
      if (await leave.count()) await leave.first().click().catch(() => {});
      await page.waitForTimeout(300);
    }

    // EN / BG
    for (const [lang, expect] of [
      ['en', 'Submit readings'],
      ['bg', 'Предай показания'],
    ]) {
      await page.evaluate((l) => {
        try {
          localStorage.setItem('ui_locale', l);
        } catch {}
      }, lang);
      await page.goto(`${BASE}/admin?section=${WATER}&tab=readings`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(500);
      const langBtn = page.getByRole('button', { name: new RegExp(`^${lang}$`, 'i') });
      if (await langBtn.count()) {
        await langBtn.first().click();
        await page.waitForTimeout(700);
      }
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
      await page.waitForTimeout(800);
      if (await langBtn.count()) {
        await langBtn.first().click();
        await page.waitForTimeout(800);
      }
      const found = await page.evaluate((exp) => {
        const b = [...document.querySelectorAll('main button[aria-label]')].find(
          (el) => el.getAttribute('aria-label') === exp && el.getBoundingClientRect().width > 0,
        );
        return b?.getAttribute('aria-label') || null;
      }, expect);
      note(`${lang} aria`, found === expect, { detail: found || 'missing' });
      await page.screenshot({ path: path.join(OUT, `submit-icon-water-${lang}.png`), fullPage: false });
    }

    await context.close();
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobile = await mobileCtx.newPage();
    await login(mobile);
    await mobile.goto(`${BASE}/admin?section=${EL}&tab=readings`, { waitUntil: 'domcontentloaded' });
    await mobile.waitForSelector('main ul > li', { state: 'attached', timeout: 45000 });
    await mobile.waitForTimeout(900);
    const mm = await measure(mobile);
    note('mobile el icons', mm.visible > 0 && mm.hitW >= 44, { detail: JSON.stringify(mm) });
    await mobile.screenshot({ path: path.join(OUT, 'submit-icon-el-mobile-390.png'), fullPage: false });
    await mobileCtx.close();
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\nSUMMARY', { total: results.length, failed: failed.length });
  fs.writeFileSync(path.join(OUT, 'submit-icon-verify.json'), JSON.stringify(results, null, 2));
  if (failed.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
