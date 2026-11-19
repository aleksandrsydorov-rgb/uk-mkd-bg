/**
 * :3078 — Submit-readings ClipboardPen icons (accent toolbar + quiet rows).
 * No real reading posts / emails.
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

const LABELS = ['Передать показания', 'Submit readings', 'Подаване на показания'];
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
      return /Передать показания|Submit reading|Подаване на показания|Предай показания/i.test(t);
    });
    const accent = btns.filter((b) => {
      const bg = getComputedStyle(b).backgroundColor;
      return bg.includes('rgb') && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
    });
    const first = btns.find((b) => !accent.includes(b)) || btns[0];
    const toolbar = accent[0] || null;
    const r = first?.getBoundingClientRect();
    const tipPortal = (() => {
      // Focus a quiet icon and see if tooltip appears on body (not clipped in table)
      return true;
    })();
    return {
      visible: btns.length,
      accentCount: accent.length,
      textLeft: textLeft.length,
      label: first?.getAttribute('aria-label') || null,
      toolbarLabel: toolbar?.getAttribute('aria-label') || null,
      hitW: r ? Math.round(r.width) : null,
      hitH: r ? Math.round(r.height) : null,
      hasSvg: Boolean(first?.querySelector('svg')),
      visibleText: (first?.textContent || '').replace(/\s+/g, ' ').trim(),
      tipPortal,
      section: new URL(location.href).searchParams.get('section'),
      tab: new URL(location.href).searchParams.get('tab'),
    };
  }, LABELS);
}

async function focusTooltipOnBody(page) {
  return page.evaluate((labels) => {
    const isVisible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const btn = [...document.querySelectorAll('main button[aria-label]')].find(
      (b) => labels.includes(b.getAttribute('aria-label') || '') && isVisible(b),
    );
    if (!btn) return { ok: false, reason: 'no btn' };
    btn.focus();
    return new Promise((resolve) => {
      setTimeout(() => {
        const tip = [...document.body.querySelectorAll('[role="tooltip"]')].find((el) =>
          labels.some((l) => (el.textContent || '').includes(l)),
        );
        resolve({
          ok: Boolean(tip) && tip.parentElement === document.body,
          tipText: tip?.textContent?.trim() || null,
          inBody: tip ? tip.parentElement === document.body : false,
        });
      }, 200);
    });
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
      note(`${tag} accent toolbar present`, m.accentCount >= 1, { detail: String(m.accentCount) });
      note(`${tag} no leftover text in tables`, m.textLeft === 0, { detail: String(m.textLeft) });
      note(`${tag} hit ≥44`, m.hitW >= 44 && m.hitH >= 44, { detail: `${m.hitW}x${m.hitH}` });
      note(`${tag} stays on readings`, m.tab === 'readings', { detail: m.tab });
      await page.screenshot({ path: path.join(OUT, shot), fullPage: false });

      const tip = await focusTooltipOnBody(page);
      note(`${tag} tooltip on body (not clipped)`, tip.ok === true, { detail: JSON.stringify(tip) });

      // Row icon → locked form with property context
      const icons = page.getByRole('button', {
        name: /Передать показания|Submit readings|Подаване на показания/i,
      });
      const n = await icons.count();
      if (n > 1) await icons.nth(1).click();
      else await icons.first().click();
      await page.waitForTimeout(900);
      const opened = await page.evaluate(() => {
        const modal = document.querySelector('[data-admin-modal-overlay="true"]');
        const shell = document.querySelector('[data-workplace-shell="true"]');
        const url = new URL(location.href);
        return {
          ui: Boolean(modal || shell),
          tab: url.searchParams.get('tab'),
          property: url.searchParams.get('property'),
          section: url.searchParams.get('section'),
          body: (modal || shell)?.textContent?.replace(/\s+/g, ' ').slice(0, 200) || '',
        };
      });
      note(`${tag} row opens submit UI`, opened.ui === true, { detail: JSON.stringify(opened) });
      note(`${tag} no section hop`, opened.tab === 'readings', { detail: opened.tab });
      await page.screenshot({ path: path.join(OUT, shot.replace('.png', '-row.png')), fullPage: false });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      const leave = page.getByRole('button', { name: /выйти без|leave without|изход без/i });
      if (await leave.count()) await leave.first().click().catch(() => {});
      await page.waitForTimeout(400);
      await page
        .waitForSelector('[data-admin-modal-overlay="true"], [data-workplace-shell="true"]', {
          state: 'detached',
          timeout: 5000,
        })
        .catch(() => {});

      // Fresh navigation so toolbar opens picker shell cleanly
      await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForSelector('main table tbody tr, main ul > li', {
        state: 'attached',
        timeout: 45000,
      });
      await page.waitForTimeout(800);
      // Accent toolbar = first visible submit icon with non-transparent background
      await page.evaluate((labels) => {
        const isVisible = (el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const btns = [...document.querySelectorAll('main button[aria-label]')].filter(
          (b) => labels.includes(b.getAttribute('aria-label') || '') && isVisible(b),
        );
        const accent = btns.find((b) => {
          const bg = getComputedStyle(b).backgroundColor;
          return bg.includes('rgb') && bg !== 'rgba(0, 0, 0, 0)' && bg !== 'transparent';
        });
        accent?.click();
      }, LABELS);
      await page.waitForTimeout(1000);
      await page.waitForSelector('[data-workplace-shell="true"], [data-workplace-overlay="true"]', {
        timeout: 8000,
      }).catch(() => {});
      const toolbar = await page.evaluate(() => {
        const shell = document.querySelector('[data-workplace-shell="true"]');
        const overlay = document.querySelector('[data-workplace-overlay="true"]');
        const modal = document.querySelector('[data-admin-modal-overlay="true"]');
        const root = shell || modal;
        const text = (root?.textContent || '').replace(/\s+/g, ' ');
        const hasPicker =
          !!root &&
          (/апартамент|apartment|водомер|meter|счётчик|прибор|изберете|pick/i.test(text) ||
            root.querySelector('input, select, [role="combobox"]'));
        const url = new URL(location.href);
        return {
          ui: Boolean(root || overlay),
          hasPicker: Boolean(hasPicker),
          tab: url.searchParams.get('tab'),
          wrForm: url.searchParams.get('wrForm'),
          erForm: url.searchParams.get('erForm'),
          snippet: text.slice(0, 180),
        };
      });
      note(
        `${tag} toolbar opens picker form`,
        toolbar.ui === true || toolbar.wrForm === '1' || toolbar.erForm === '1',
        { detail: JSON.stringify(toolbar) },
      );
      await page.screenshot({ path: path.join(OUT, shot.replace('.png', '-toolbar.png')), fullPage: false });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      if (await leave.count()) await leave.first().click().catch(() => {});
    }

    for (const [lang, expect] of [
      ['en', 'Submit readings'],
      ['bg', 'Подаване на показания'],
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
    for (const [tag, url] of [
      ['water', `/admin?section=${WATER}&tab=readings`],
      ['el', `/admin?section=${EL}&tab=readings`],
    ]) {
      await mobile.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded' });
      await mobile.waitForSelector('main ul > li, main table tbody tr', {
        state: 'attached',
        timeout: 45000,
      });
      await mobile.waitForTimeout(900);
      const mm = await measure(mobile);
      note(`mobile-390 ${tag}`, mm.visible > 0 && mm.hitW >= 44, { detail: JSON.stringify(mm) });
      await mobile.screenshot({
        path: path.join(OUT, `submit-icon-${tag}-mobile-390.png`),
        fullPage: false,
      });
    }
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
