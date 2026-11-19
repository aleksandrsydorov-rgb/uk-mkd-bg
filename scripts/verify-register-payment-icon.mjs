/**
 * :3078 — «Register payment» action is a shared Banknote IconButton (no visible text label).
 * Does not create real payments.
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

async function measurePayIcons(page) {
  return page.evaluate(() => {
    const labels = [
      'Зарегистрировать оплату',
      'Register payment',
      'Регистриране на плащане',
      'Регистрирай плащане',
    ];
    const isVisible = (el) => {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const all = [...document.querySelectorAll('main button[aria-label]')].filter((b) =>
      labels.some((l) => (b.getAttribute('aria-label') || '') === l),
    );
    const btns = all.filter(isVisible);
    const textPay = [...document.querySelectorAll('main table button, main ul button')].filter((b) => {
      if (!isVisible(b)) return false;
      const t = (b.textContent || '').replace(/\s+/g, ' ').trim();
      return /Зарегистрировать оплату|Register payment|Регистриране на плащане|Зарег\. оплату|Record pay|Рег\. плащане/i.test(
        t,
      );
    });
    const first = btns[0];
    const r = first?.getBoundingClientRect();
    const work =
      document.querySelector('[data-workplace-work-area="true"]') || document.querySelector('main');
    const workRect = work?.getBoundingClientRect();
    const svg = first?.querySelector('svg');
    return {
      iconBtnCount: btns.length,
      iconBtnAll: all.length,
      leftoverTextPayInTables: textPay.length,
      firstLabel: first?.getAttribute('aria-label') || null,
      hitW: r ? Math.round(r.width) : null,
      hitH: r ? Math.round(r.height) : null,
      hasSvg: Boolean(svg),
      fullyInWork:
        !!r &&
        !!workRect &&
        r.left >= workRect.left - 1 &&
        r.right <= workRect.right + 1,
      visibleText: (first?.textContent || '').replace(/\s+/g, ' ').trim(),
    };
  });
}

async function openAndShot(page, url, shotName) {
  await page.goto(`${BASE}${url}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('main table tbody tr, main ul > li', {
    state: 'attached',
    timeout: 45000,
  });
  await page.waitForTimeout(900);
  const m = await measurePayIcons(page);
  await page.screenshot({ path: path.join(OUT, shotName), fullPage: false });
  return m;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);

    for (const [tag, url, shot] of [
      ['water-payments', `/admin?section=${WATER}&tab=payments`, 'pay-icon-water-payments.png'],
      ['water-finance', `/admin?section=${WATER}&tab=finance`, 'pay-icon-water-finance.png'],
      ['el-payments', `/admin?section=${EL}&tab=payments`, 'pay-icon-el-payments.png'],
      ['el-finance', `/admin?section=${EL}&tab=finance`, 'pay-icon-el-finance.png'],
    ]) {
      const m = await openAndShot(page, url, shot);
      note(`${tag} icon buttons present`, m.iconBtnCount > 0, { detail: JSON.stringify(m) });
      note(`${tag} no leftover text pay in tables`, m.leftoverTextPayInTables === 0, {
        detail: String(m.leftoverTextPayInTables),
      });
      note(`${tag} hit area ≥44`, m.hitW >= 44 && m.hitH >= 44, {
        detail: `${m.hitW}x${m.hitH}`,
      });
      note(`${tag} has Banknote svg`, m.hasSvg === true);
      note(`${tag} fully in work area`, m.fullyInWork === true, { detail: JSON.stringify(m) });
      note(`${tag} no visible label text`, !m.visibleText || m.visibleText.length === 0, {
        detail: m.visibleText,
      });

      // Open popup via icon — no real submit
      const payIcon = page.getByRole('button', {
        name: /Зарегистрировать оплату|Register payment|Регистриране на плащане|Регистрирай плащане/i,
      });
      await payIcon.first().click();
      await page.waitForTimeout(700);
      const modal = await page.locator('[data-admin-modal-overlay="true"]').count();
      note(`${tag} opens pay modal`, modal > 0);
      await page.screenshot({ path: path.join(OUT, shot.replace('.png', '-popup.png')), fullPage: false });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      if (await page.locator('[data-admin-modal-overlay="true"]').count()) {
        await page
          .getByRole('button', { name: /выйти без|leave without|изход без/i })
          .first()
          .click()
          .catch(() => {});
        await page.waitForTimeout(300);
      }
    }

    // EN / BG aria (storage key is ui_locale)
    for (const [lang, expect] of [
      ['en', 'Register payment'],
      ['bg', 'Регистриране на плащане'],
    ]) {
      await page.evaluate((l) => {
        try {
          localStorage.setItem('ui_locale', l);
        } catch {}
      }, lang);
      await page.goto(`${BASE}/admin?section=${EL}&tab=payments`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(600);
      const langBtn = page.getByRole('button', { name: new RegExp(`^${lang}$`, 'i') });
      if (await langBtn.count()) {
        await langBtn.first().click();
        await page.waitForTimeout(700);
      }
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
      await page.waitForTimeout(900);
      if (await langBtn.count()) {
        await langBtn.first().click();
        await page.waitForTimeout(900);
      }
      const label = await page.evaluate((exp) => {
        const visible = [...document.querySelectorAll('main button[aria-label]')].find((b) => {
          const r = b.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && (b.getAttribute('aria-label') || '').length > 0;
        });
        const match = document.querySelector(`main button[aria-label="${exp}"]`);
        return {
          expect: exp,
          found: match?.getAttribute('aria-label') || null,
          sample: visible?.getAttribute('aria-label') || null,
        };
      }, expect);
      note(`${lang} aria-label`, label.found === expect, { detail: JSON.stringify(label) });
      await page.screenshot({ path: path.join(OUT, `pay-icon-el-${lang}.png`), fullPage: false });
    }

    // Mobile stacked — icon present
    await context.close();
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobile = await mobileCtx.newPage();
    await login(mobile);
    await mobile.goto(`${BASE}/admin?section=${EL}&tab=payments`, { waitUntil: 'domcontentloaded' });
    await mobile.waitForSelector('main ul > li', { state: 'attached', timeout: 45000 });
    await mobile.waitForTimeout(900);
    const mm = await measurePayIcons(mobile);
    note('mobile el icon buttons', mm.iconBtnCount > 0 && mm.hitW >= 44, { detail: JSON.stringify(mm) });
    await mobile.screenshot({ path: path.join(OUT, 'pay-icon-el-mobile-390.png'), fullPage: false });
    await mobileCtx.close();
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log('\nSUMMARY', { total: results.length, failed: failed.length });
  fs.writeFileSync(path.join(OUT, 'pay-icon-verify.json'), JSON.stringify(results, null, 2));
  if (failed.length) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
