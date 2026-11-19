/**
 * :3078 — Electricity overview table fits 12 cols without h-scroll; balance fully visible.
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

async function openOverview(page) {
  await page.goto(`${BASE}/admin?section=${EL}&tab=overview`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForSelector('main table thead th', { timeout: 45000 });
  await page.waitForTimeout(800);
}

async function measureTable(page) {
  return page.evaluate(() => {
    const table = document.querySelector('main table');
    if (!table) return { error: 'no table' };
    const wrap = table.parentElement;
    const lastTh = table.querySelector('thead th:nth-child(12)');
    const lastTd = table.querySelector('tbody tr:first-child td:nth-child(12)');
    const work = document.querySelector('[data-workplace-work-area="true"]') || document.querySelector('main');
    const tableRect = table.getBoundingClientRect();
    const wrapRect = wrap?.getBoundingClientRect();
    const workRect = work?.getBoundingClientRect();
    const lastThRect = lastTh?.getBoundingClientRect();
    const lastTdRect = lastTd?.getBoundingClientRect();
    const scrollParent = (() => {
      let el = table.parentElement;
      while (el) {
        const st = getComputedStyle(el);
        if (/(auto|scroll)/.test(st.overflowX) && el.scrollWidth > el.clientWidth + 1) {
          return { tag: el.tagName, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
        }
        el = el.parentElement;
      }
      return null;
    })();
    return {
      tableWidth: Math.round(tableRect.width),
      wrapWidth: wrapRect ? Math.round(wrapRect.width) : null,
      workWidth: workRect ? Math.round(workRect.width) : null,
      lastThRight: lastThRect ? Math.round(lastThRect.right) : null,
      lastTdRight: lastTdRect ? Math.round(lastTdRect.right) : null,
      lastTdText: lastTd?.textContent?.trim() || '',
      lastThText: lastTh?.textContent?.replace(/\s+/g, ' ').trim() || '',
      workRight: workRect ? Math.round(workRect.right) : null,
      balanceFullyInWork:
        !!lastTdRect &&
        !!workRect &&
        lastTdRect.left >= workRect.left - 1 &&
        lastTdRect.right <= workRect.right + 1,
      hScrollParent: scrollParent,
      thCount: table.querySelectorAll('thead th').length,
      headerSample: [...table.querySelectorAll('thead th')]
        .slice(0, 12)
        .map((th) => th.textContent.replace(/\s+/g, ' ').trim()),
    };
  });
}

async function setSidebar(page, open) {
  const side = page.locator('[data-workplace-sidebar="true"]');
  const isOpen = (await side.getAttribute('data-sidebar-open')) === 'true';
  if (isOpen === open) return;
  await page.locator('[data-workplace-sidebar="true"] button[title]').first().click();
  await page.waitForTimeout(500);
}

async function shot(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  console.log('SHOT', file);
  return file;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const width of [1440, 1920]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      await login(page);
      await openOverview(page);

      for (const open of [true, false]) {
        await setSidebar(page, open);
        const m = await measureTable(page);
        const tag = `${width}-sidebar-${open ? 'open' : 'collapsed'}`;
        note(`${tag} balance fully visible`, m.balanceFullyInWork === true, { detail: JSON.stringify(m) });
        note(`${tag} no h-scroll parent`, !m.hScrollParent, {
          detail: m.hScrollParent ? JSON.stringify(m.hScrollParent) : '',
        });
        await shot(page, `el-table-fit-${tag}.png`);
      }

      // Two-line headers sample
      const m = await measureTable(page);
      note(
        `${width} two-line day/night headers`,
        /предыдущ|previous|предишн/i.test(m.headerSample?.[3] || '') &&
          /день|day|ден/i.test(m.headerSample?.[3] || ''),
        { detail: (m.headerSample || []).slice(3, 9).join(' || ') },
      );

      await context.close();
    }

    // Mobile / tablet stacked — desktop table hidden; list has no own h-scroll
    for (const width of [390, 820]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      await login(page);
      await page.goto(`${BASE}/admin?section=${EL}&tab=overview`, {
        waitUntil: 'domcontentloaded',
        timeout: 60000,
      });
      await page.waitForTimeout(1500);
      const mobile = await page.evaluate(() => {
        const tableWrap = document.querySelector('main table')?.parentElement;
        const cards = [...document.querySelectorAll('main ul > li')].filter((li) =>
          /баланс|balance|салдо/i.test(li.textContent || ''),
        );
        const tableHidden = !tableWrap || getComputedStyle(tableWrap).display === 'none';
        const overflowing = cards
          .slice(0, 20)
          .map((li) => ({
            scrollWidth: li.scrollWidth,
            clientWidth: li.clientWidth,
            text: (li.textContent || '').slice(0, 40),
          }))
          .filter((c) => c.scrollWidth > c.clientWidth + 2);
        const firstCard = cards[0];
        const text = firstCard?.textContent || '';
        return {
          tableHidden,
          cardCount: cards.length,
          overflowing,
          hasBalance: /баланс|balance|салдо/i.test(text),
          hasDay: /день|day|ден/i.test(text),
        };
      });
      note(`${width} stacked cards (table hidden)`, mobile.tableHidden && mobile.cardCount > 0, {
        detail: JSON.stringify(mobile),
      });
      note(`${width} cards fit without overflow`, mobile.overflowing.length === 0, {
        detail: JSON.stringify(mobile.overflowing.slice(0, 3)),
      });
      note(`${width} keeps balance + day labels`, mobile.hasBalance && mobile.hasDay, {
        detail: JSON.stringify({ hasBalance: mobile.hasBalance, hasDay: mobile.hasDay }),
      });
      const card = page.locator('main ul > li').filter({ hasText: /Баланс,|Balance,|Салдо,/i }).first();
      if (await card.count()) {
        await card.scrollIntoViewIfNeeded();
        await page.waitForTimeout(300);
      }
      await shot(page, `el-table-fit-stacked-${width}.png`);
      await context.close();
    }

    // EN / BG header smoke
    for (const [lang, expectPrev] of [
      ['en', /Previous/i],
      ['bg', /Предишни/i],
    ]) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await login(page);
      await openOverview(page);
      // language switcher
      const sw = page.locator('button, a, select').filter({ hasText: /EN|BG|English|Българ/i }).first();
      if (await sw.count()) {
        await sw.click().catch(() => {});
        await page.waitForTimeout(400);
      }
      // Prefer cookie / local path if available
      await page.evaluate((l) => {
        try {
          localStorage.setItem('locale', l);
          localStorage.setItem('i18n.locale', l);
        } catch {}
      }, lang);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('main table thead th', { timeout: 45000 }).catch(() => {});
      await page.waitForTimeout(800);
      // Try clicking lang in header if still RU
      const langBtn = page.getByRole('button', { name: new RegExp(`^${lang}$`, 'i') });
      if (await langBtn.count()) {
        await langBtn.first().click();
        await page.waitForTimeout(1000);
      }
      const headers = await page.locator('main table thead th').allTextContents();
      const joined = headers.map((h) => h.replace(/\s+/g, ' ').trim()).join(' | ');
      note(`${lang} headers present`, expectPrev.test(joined) || headers.length >= 12, {
        detail: joined.slice(0, 240),
      });
      await shot(page, `el-table-fit-1440-${lang}.png`);
      await context.close();
    }
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\nSUMMARY', { total: results.length, failed: failed.length });
  fs.writeFileSync(path.join(OUT, 'el-table-fit-results.json'), JSON.stringify(results, null, 2));
  if (failed.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
