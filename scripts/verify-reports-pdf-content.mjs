/**
 * Deep PDF content check for Reporting workplace on :3078.
 * Compares on-screen KPIs/filters with the HTML snapshot used to rasterize PDF
 * (jsPDF path is canvas-based, so byte PDF text extract is not usable).
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

async function waitReady(page) {
  await page
    .waitForFunction(
      () => {
        const t = document.body?.innerText || '';
        if (/Rendering\.\.\.|Compiling/i.test(t)) return false;
        if (/Загрузка|Loading|Зареждане/i.test(t) && t.replace(/\s+/g, ' ').trim().length < 80)
          return false;
        return true;
      },
      null,
      { timeout: 180000 },
    )
    .catch(() => {});
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(400);
  if (/\/admin/.test(page.url()) && (await page.locator('input[type="email"]').count()) === 0) {
    await waitReady(page);
    return;
  }
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
  await waitReady(page);
}

async function openReports(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('отчётность')}`, {
    waitUntil: 'domcontentloaded',
    timeout: 90000,
  });
  await waitReady(page);
  await page.waitForTimeout(1000);
}

async function armPdfHtmlCapture(page) {
  await page.evaluate(() => {
    window.__lastPdfText = '';
    window.__lastPdfHtml = '';
    if (window.__pdfObs) window.__pdfObs.disconnect();
    const obs = new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          const el = /** @type {HTMLElement} */ (n);
          if (el.getAttribute?.('aria-hidden') !== 'true') continue;
          const html = el.innerHTML || '';
          if (!html || html.length < 40) continue;
          if (!/letter-spacing|mkd-|font-size:11px/i.test(html)) continue;
          window.__lastPdfHtml = html;
          window.__lastPdfText = (el.innerText || '').replace(/\s+/g, ' ').trim();
        }
      }
    });
    obs.observe(document.body, { childList: true, subtree: false });
    window.__pdfObs = obs;
  });
}

function moneyTokens(text) {
  const out = [];
  const re = /\d{1,3}(?:[\s\u00a0]\d{3})*(?:[.,]\d{2})?|\d+[.,]\d{2}/g;
  let m;
  while ((m = re.exec(text))) out.push(m[0].replace(/\s+/g, ' ').trim());
  return [...new Set(out)].filter((x) => x.length >= 1).slice(0, 24);
}

function normalizeNum(s) {
  return String(s).replace(/[\s\u00a0]/g, '').replace(',', '.');
}

async function capturePdfForOpenReport(page, label) {
  await armPdfHtmlCapture(page);
  const panel = page.locator('main, [data-admin-main], body').first();
  await page.waitForTimeout(400);
  await waitReady(page);
  const screenText = ((await panel.innerText()) || '').replace(/\s+/g, ' ').trim();
  const screenNums = moneyTokens(screenText);

  const pdfBtn = page.getByRole('button', { name: /Скачать PDF|Download PDF|Изтегли PDF|Скачать|Download/i }).first();
  await pdfBtn.waitFor({ state: 'visible', timeout: 60000 });
  // Wait until not "preparing"
  await page
    .waitForFunction(() => {
      const b = [...document.querySelectorAll('button')].find((el) =>
        /PDF|Скачать|Download|Изтегли/i.test(el.textContent || ''),
      );
      if (!b) return false;
      const t = (b.textContent || '').trim();
      return !/Готовим|Preparing|Подготвяме/i.test(t) && !b.disabled;
    }, null, { timeout: 60000 })
    .catch(() => {});
  await pdfBtn.click();
  await page
    .waitForFunction(() => Boolean(window.__lastPdfText && window.__lastPdfText.length > 20), null, {
      timeout: 90000,
    })
    .catch(() => {});
  const pdfText = await page.evaluate(() => window.__lastPdfText || '');
  const pdfNums = moneyTokens(pdfText);

  const shared = screenNums.filter((n) =>
    pdfNums.some((p) => normalizeNum(p) === normalizeNum(n) || pdfText.includes(n)),
  );
  const titleHit =
    pdfText.includes(label) ||
    /Сводка|Реестр|Такса|Капитал|Коммунал|Расход|Заявк|summary|Debt|Register|Building/i.test(pdfText);

  return {
    label,
    screenSample: screenText.slice(0, 220),
    pdfSample: pdfText.slice(0, 280),
    screenNumCount: screenNums.length,
    pdfNumCount: pdfNums.length,
    sharedNumCount: shared.length,
    sharedNums: shared.slice(0, 12),
    titleHit,
    pdfLen: pdfText.length,
    ok: pdfText.length > 40 && titleHit && (shared.length >= 1 || screenNums.length === 0),
  };
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const scenarios = [];

  await login(page);
  const ruBtn = page.getByRole('button', { name: /^RU$/i }).first();
  if ((await ruBtn.count()) > 0) {
    await ruBtn.click();
    await page.waitForTimeout(600);
  }
  await openReports(page);
  const reportNav = page.locator(
    'nav[aria-label="Отчёты"], nav[aria-label="Reports"], nav[aria-label="Отчети"]',
  );

  // Scenario A: default building summary — change year filter then PDF
  const yearSelect = page.locator('select').first();
  if ((await yearSelect.count()) > 0) {
    await yearSelect.waitFor({ state: 'visible', timeout: 30000 });
    const opts = await yearSelect.locator('option').allTextContents();
    const pick =
      opts.map((o) => o.trim()).find((o) => /^20\d{2}$/.test(o)) ||
      opts.map((o) => o.trim()).find(Boolean);
    if (pick) {
      await yearSelect.selectOption({ label: pick }).catch(async () => {
        await yearSelect.selectOption({ value: pick }).catch(() => {});
      });
      await page.waitForTimeout(900);
      await waitReady(page);
    }
  }
  scenarios.push(await capturePdfForOpenReport(page, 'Сводка по дому'));

  // Scenario B: debt with same filter context
  await reportNav.getByRole('button', { name: 'Такса: задолженность' }).click();
  await page.waitForTimeout(900);
  await waitReady(page);
  scenarios.push(await capturePdfForOpenReport(page, 'Такса: задолженность'));

  // Scenario C: UK expenses
  await reportNav.getByRole('button', { name: 'Расходы УК' }).click();
  await page.waitForTimeout(900);
  await waitReady(page);
  scenarios.push(await capturePdfForOpenReport(page, 'Расходы УК'));

  await page.screenshot({
    path: path.join(OUT, 'reports-pdf-content-1440.png'),
    fullPage: true,
  });
  await browser.close();

  const ok = scenarios.length >= 2 && scenarios.every((s) => s.ok);
  const report = {
    ok,
    sha,
    base: BASE,
    at: new Date().toISOString(),
    scenarios,
  };
  fs.writeFileSync(path.join(OUT, 'reports-pdf-content-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
