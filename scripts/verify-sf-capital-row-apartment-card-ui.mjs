/**
 * SF + Capital register rows open apartment modal (Finance), not module detail shell.
 * :3078 — click name/mid/sum for №1 and №7; close keeps section; 1440/390; 115.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(400);
  if (/\/admin/.test(page.url())) return;
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
}

async function setLang(page, code) {
  await page.keyboard.press('Escape').catch(() => {});
  const btn = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') });
  if (await btn.count()) {
    await btn.first().click({ force: true });
    await page.waitForTimeout(400);
  }
}

function shell(page) {
  return page.locator('[data-workplace-shell="true"]');
}

async function gotoSection(page, section) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent(section)}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 60000 });
  await page.waitForTimeout(900);
}

async function clickRowTarget(page, aptN, sectionHint, where) {
  return page.evaluate(
    ({ aptN: n, hint, where: w }) => {
      const rows = [...document.querySelectorAll('main table tbody tr')].filter((tr) => {
        const t = tr.innerText || '';
        return new RegExp(`№\\s*${n}(?!\\d)`).test(t) && (!hint || t.includes(hint));
      });
      const tr = rows[0];
      if (!tr) return { ok: false, reason: 'row_missing' };
      tr.scrollIntoView({ block: 'center' });
      if (w === 'name') {
        const a = tr.querySelector('a[data-apartment-card-overlay], a[href*="cardProperty"], a[href*="property="]');
        if (a) {
          a.click();
          return { ok: true, via: 'link' };
        }
        const cell = tr.querySelector('td');
        cell?.click();
        return { ok: true, via: 'first_td' };
      }
      if (w === 'mid') {
        const tds = [...tr.querySelectorAll('td')];
        const mid = tds[Math.min(2, tds.length - 1)];
        mid?.click();
        return { ok: true, via: 'mid_td' };
      }
      // sum / balance — last money-ish cell before actions
      const tds = [...tr.querySelectorAll('td')];
      const money = [...tds].reverse().find((td) => /€|\d[,.]\d{2}/.test(td.innerText || ''));
      (money || tds[tds.length - 1])?.click();
      return { ok: true, via: 'sum_td' };
    },
    { aptN, hint: sectionHint, where },
  );
}

async function assertApartmentFinanceCard(page, aptN) {
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 30000 });
  await page.waitForTimeout(800);
  const text = await shell(page).innerText();
  const url = page.url();
  const hasCard = new RegExp(`Апартамент\\s*№\\s*${aptN}|Apartment\\s*№?\\s*${aptN}`, 'i').test(text);
  const financeActive =
    /Финансовая сводка|Apartment financial summary|Финансова сводка/i.test(text) ||
    (await shell(page).getByRole('tab', { name: /Финансы|Finance|Финанси/i }).getAttribute('aria-selected')) ===
      'true' ||
    /cardTab=финансы|cardTab=%D1%84%D0%B8%D0%BD%D0%B0%D0%BD%D1%81%D1%8B/.test(url);
  const moduleDetail =
    /К реестру|Back to register|Към регистъра|capitalChargeOne|Начислить по апартаменту|feePayTitle/i.test(
      text,
    ) && /Оценка|Assessment|Начисления по квартире/i.test(text);
  // Module shell usually has «К реестру» + charge/pay forms; apartment summary has finance table title.
  const isModuleShell =
    /К реестру|Back to register|Към регистъра/i.test(text) &&
    !/Финансовая сводка|Apartment financial summary|Финансова сводка/i.test(text);
  return { hasCard, financeActive, isModuleShell, moduleDetail, url };
}

async function closeCard(page) {
  await shell(page).locator('[data-workplace-close="true"]').click({ force: true }).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(500);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');

  const results = {};

  for (const [key, section] of [
    ['sf', 'такса'],
    ['capital', 'капремонт'],
  ]) {
    await gotoSection(page, section);
    const rowCount = await page.locator('main table tbody tr').count();

    const clicks = {};
    for (const apt of [1, 7]) {
      for (const where of ['name', 'mid', 'sum']) {
        const click = await clickRowTarget(page, apt, 'A / 1', where);
        await page.waitForTimeout(600);
        const card = await assertApartmentFinanceCard(page, apt);
        clicks[`apt${apt}_${where}`] = { click, ...card };
        if (apt === 7 && where === 'name') {
          await page.screenshot({
            path: path.join(OUT, `economy-${key}-row-open-apt7-1440.png`),
            fullPage: false,
          });
          await page.screenshot({
            path: path.join(OUT, `economy-${key}-row-open-apt7-1440-${sha}.png`),
            fullPage: false,
          });
        }
        await closeCard(page);
        // Still on same section with table
        const stillHere =
          page.url().includes(encodeURIComponent(section)) ||
          page.url().includes(section) ||
          (await page.locator('main table tbody tr').count()) > 0;
        clicks[`apt${apt}_${where}`].returnedToRegister = stillHere;
        await page.waitForTimeout(300);
      }
    }

    // filters preserved smoke: set search then open/close
    const search = page.locator('main input[type="search"]').first();
    let filterKept = true;
    if (await search.count()) {
      await search.fill('7');
      await page.waitForTimeout(500);
      await clickRowTarget(page, 7, 'A / 1', 'mid');
      await page.waitForTimeout(700);
      await closeCard(page);
      const v = await search.inputValue().catch(() => '');
      filterKept = v.includes('7');
      await search.fill('');
      await page.waitForTimeout(400);
    }

    results[key] = {
      rowCount,
      clicks,
      filterKept,
      allOk: Object.values(clicks).every(
        (c) =>
          c.click?.ok &&
          c.hasCard &&
          c.financeActive &&
          !c.isModuleShell &&
          c.returnedToRegister,
      ),
    };
  }

  // i18n + 390 on SF
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoSection(page, 'такса');
  await clickRowTarget(page, 7, null, 'mid');
  await page.waitForTimeout(900);
  await page.screenshot({
    path: path.join(OUT, 'economy-sf-row-open-apt7-390.png'),
    fullPage: false,
  });
  await closeCard(page);

  await page.setViewportSize({ width: 1440, height: 900 });
  const i18n = {};
  for (const lang of ['EN', 'BG', 'RU']) {
    await setLang(page, lang);
    await gotoSection(page, 'капремонт');
    await clickRowTarget(page, 7, 'A / 1', 'name');
    await page.waitForTimeout(900);
    const body = await shell(page).innerText().catch(() => '');
    i18n[lang] = {
      finance:
        /Financial summary|Финансовая сводка|Финансова сводка|Finance|Финансы|Финанси/i.test(body),
      apt7: /№\s*7/.test(body),
      notModuleBack: !/Back to register/i.test(body) || /Financial summary|Финансовая сводка|Финансова сводка/i.test(body),
    };
    await closeCard(page);
  }

  await browser.close();

  const report = {
    ok:
      results.sf?.allOk &&
      results.capital?.allOk &&
      results.sf.rowCount >= 100 &&
      results.capital.rowCount >= 100 &&
      i18n.RU.finance &&
      i18n.EN.finance &&
      i18n.BG.finance,
    results,
    i18n,
    capitalChargePath:
      'Bulk year charge remains on Капремонт → tab «Начисления» (capitalChargeAll). Single-apartment charge UI remains in module card view (openCard / ?property=), not opened from register rows. Payments stay via RegisterPaymentIconButton popup.',
    screenshots: [
      'economy-sf-row-open-apt7-1440.png',
      'economy-capital-row-open-apt7-1440.png',
      'economy-sf-row-open-apt7-390.png',
    ],
    sha,
    base: BASE,
  };

  fs.writeFileSync(
    path.join(OUT, 'economy-sf-capital-row-apartment-card-verify.json'),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
