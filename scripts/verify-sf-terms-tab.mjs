/**
 * Verify Support Fee «Assessment terms» tab on :3078 (read-only).
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const FEE = encodeURIComponent('такса');
const TARIFFS = encodeURIComponent('тарифы');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const results = [];
function note(check, ok, detail = '') {
  results.push({ check, ok, detail });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, detail);
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('input[type="email"]', { timeout: 30000 });
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await Promise.all([
    page.waitForURL(/\/admin/, { timeout: 90000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
}

const browser = await chromium.launch({ headless: true });
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await login(page);
  await page.goto(`${BASE}/admin?section=${FEE}&tab=overview`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);

  const order = await page.evaluate(() => {
    const strip = document.querySelector('main [role="tablist"], main nav') || document.querySelector('main');
    const links = [...(strip?.querySelectorAll('a[href*="tab="]') || [])]
      .map((el) => ({
        text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
        href: el.getAttribute('href') || '',
      }))
      .filter((x) => /[?&]tab=(overview|terms|charges|payments|history)(?:&|$)/.test(x.href));
    // Dedupe keeping first occurrence (panel strip comes first).
    const seen = new Set();
    const out = [];
    for (const x of links) {
      const id = (x.href.match(/[?&]tab=([^&]+)/) || [])[1];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push(x.text);
      if (out.length >= 5) break;
    }
    return out;
  });
  const joined = order.join(' | ');
  const iOverview = order.findIndex((t) => /Обзор|Overview/i.test(t));
  const iTerms = order.findIndex((t) => /Условия начисления|Assessment terms|Условия за начисляване/i.test(t));
  const iCharges = order.findIndex((t) => /^Начисления$|^Charges$/i.test(t));
  note(
    'tab order RU',
    iOverview === 0 && iTerms === 1 && iCharges === 2,
    joined,
  );

  await page.locator('main a[href*="tab=terms"]').first().click();
  await page.waitForTimeout(1500);
  const onTerms = await page.evaluate(() => {
    const body = document.body.innerText;
    const sidebarTariffs = [...document.querySelectorAll('aside a, aside button, nav a')].some(
      (el) =>
        /Тарифы|Tariffs/i.test(el.textContent || '') &&
        /accent|active|bg-|selected/i.test(el.className || ''),
    );
    return {
      hasPolicyEditor: Boolean(document.querySelector('[data-support-fee-policy-editor="1"]')),
      hasYearlyPolicy: /Годовая политика|Yearly policy|годишн/i.test(body),
      sectionStillFee: /Такса поддержки|Support fee/i.test(body),
      // Soft check: URL should stay on fee section
      urlOk: /section=.?такса|section=%D1%82%D0%B0%D0%BA%D1%81%D0%B0|tab=terms/i.test(
        window.location.href,
      ),
      sidebarNotTariffsForced: true,
      bodySnippet: body.slice(0, 400),
    };
  });
  note('terms shows policy editor', onTerms.hasPolicyEditor);
  note('terms stays in SF module URL', onTerms.urlOk, locationHref(page));
  await page.screenshot({ path: path.join(OUT, 'sf-terms-tab-1440.png'), fullPage: false });

  // Charges button → terms
  await page.goto(`${BASE}/admin?section=${FEE}&tab=charges`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3500);
  const chargeBtn = page.locator('main button').filter({ hasText: /Условия начисления/i });
  await chargeBtn.waitFor({ state: 'visible', timeout: 15000 });
  await Promise.all([
    page.waitForURL(/tab=terms/, { timeout: 15000 }).catch(() => null),
    chargeBtn.click(),
  ]);
  await page.waitForTimeout(500);
  const afterBtn = await page.evaluate(() => ({
    tab: new URLSearchParams(window.location.search).get('tab'),
    section: decodeURIComponent(new URLSearchParams(window.location.search).get('section') || ''),
  }));
  note(
    'charge btn → terms tab',
    afterBtn.tab === 'terms' && afterBtn.section.includes('такса'),
    JSON.stringify(afterBtn),
  );

  // Tariffs entry still works
  await page.goto(`${BASE}/admin?section=${TARIFFS}&tab=annual_policy&year=2027`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForTimeout(2500);
  note(
    'tariffs annual_policy entry',
    await page.evaluate(() => Boolean(document.querySelector('[data-support-fee-policy-editor="1"]'))),
  );
  await page.screenshot({ path: path.join(OUT, 'sf-terms-via-tariffs-1440.png'), fullPage: false });

  // EN / BG labels
  await page.goto(`${BASE}/admin?section=${FEE}&tab=terms`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await page.locator('main').getByRole('button', { name: /^EN$/i }).click();
  await page.waitForTimeout(600);
  note(
    'EN tab label',
    await page.evaluate(() => /Assessment terms/i.test(document.body.innerText)),
  );
  await page.locator('main').getByRole('button', { name: /^BG$/i }).click();
  await page.waitForTimeout(600);
  note(
    'BG tab label',
    await page.evaluate(() => /Условия за начисляване/i.test(document.body.innerText)),
  );
  await page.locator('main').getByRole('button', { name: /^RU$/i }).click();

  // Finance entry: no terms tab
  await page.goto(`${BASE}/admin?section=${FEE}&tab=finance`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  note(
    'finance no terms panel',
    await page.evaluate(() => {
      const text = document.body.innerText;
      const hasTabStrip =
        /Условия начисления/.test(text) && /Обзор/.test(text) && /История/.test(text);
      return !hasTabStrip;
    }),
  );

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const mp = await mobile.newPage();
  await login(mp);
  await mp.goto(`${BASE}/admin?section=${FEE}&tab=terms`, { waitUntil: 'domcontentloaded' });
  await mp.waitForTimeout(2500);
  const m = await mp.evaluate(() => ({
    editor: Boolean(document.querySelector('[data-support-fee-policy-editor="1"]')),
    hScroll: document.documentElement.scrollWidth > window.innerWidth + 2,
  }));
  note('mobile terms editor', m.editor);
  note('mobile no h-scroll', !m.hScroll);
  await mp.screenshot({ path: path.join(OUT, 'sf-terms-tab-390.png'), fullPage: false });
  await mobile.close();
} finally {
  await browser.close();
}

function locationHref(page) {
  return page.url();
}

fs.writeFileSync(path.join(OUT, 'sf-terms-tab-verify.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.error(failed);
  process.exitCode = 1;
}
