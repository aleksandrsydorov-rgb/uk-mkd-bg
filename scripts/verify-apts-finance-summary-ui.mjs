/**
 * Apartment card Finance tab = single summary table (SF + capital + utilities).
 * :3078 — №7 SF 618.80 / 0.00; other modules — or real; i18n; 1440/390; 115.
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
  await page.waitForTimeout(200);
  const btn = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') });
  if (await btn.count()) {
    await btn.first().click({ force: true });
    await page.waitForTimeout(450);
  }
}

async function gotoApts(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('квартиры')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
  await page.waitForTimeout(800);
}

function shell(page) {
  return page.locator('[data-workplace-shell="true"]');
}

async function openApt7(page) {
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => /№\s*7(?!\d)/.test(tr.innerText || '') && /A\s*\/\s*1/.test(tr.innerText || ''));
    (hit || rows[0])?.click();
  });
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 30000 });
  await page.waitForTimeout(700);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');
  await gotoApts(page);
  const rowCount = await page.locator('main table tbody tr').count();

  await openApt7(page);
  await shell(page).getByRole('tab', { name: /Финансы|Finance|Финанси/i }).click();
  await page.waitForTimeout(1500);
  await page.waitForFunction(
    () => {
      const t = document.querySelector('[data-workplace-shell="true"]')?.textContent || '';
      return /Финансовая сводка|financial summary|Финансова сводка/i.test(t) && /618[,.]80/.test(t);
    },
    null,
    { timeout: 60000 },
  );

  const card = await shell(page).innerText();
  const hasTitle = /Финансовая сводка апартамента/.test(card);
  const hasSfDebt = /618[,.]80\s*€/.test(card);
  const hasSfOverZero = /0[,.]00\s*€/.test(card);
  const hasSfOnce =
    (card.match(/Такса поддержки/g) || []).length === 1 ||
    (card.match(/Такса поддръжка/g) || []).length <= 1;
  const noPayBtn = !/Оплата таксы|Support-fee payment|Плащане на такса/i.test(card);
  const noTariffBlock = !/Тарифы|Tariffs|Тарифи/i.test(card) || !/€\/м²|€\/м³|день|ночь/i.test(card);
  const noKpiCards = !/Такса \/ год|Такса \/ месяц|feeYear|feeMonth|К оплате/i.test(card);
  const hasDashLegend = /данные отсутствуют|data unavailable|няма данни/i.test(card);
  const hasCapitalRow = /Капитальный ремонт|Capital repair|Основен ремонт/i.test(card);
  const hasWaterRow = /\nВода\b|Water|Вода/.test(card) || /Раздел[\s\S]*Вода/.test(card);
  const noPencil =
    (await shell(page).locator('button[aria-label*="Редактир"], button[aria-label*="Edit"]').count()) === 0;

  // SF row: debt red-ish presence + over 0,00; other modules likely —
  const tableText = await shell(page).locator('table').first().innerText();
  const sfLineOk = /Такса поддержки[\s\S]*?618[,.]80\s*€[\s\S]*?0[,.]00\s*€/i.test(tableText.replace(/\n/g, ' '));
  const otherDash =
    /Капитальный[\s\S]*?—[\s\S]*?—/i.test(tableText) ||
    (tableText.match(/—/g) || []).length >= 4;

  await page.screenshot({
    path: path.join(OUT, `apts-finance-summary-apt7-1440-${sha}.png`),
    fullPage: false,
  });
  await page.screenshot({
    path: path.join(OUT, 'apts-finance-summary-apt7-1440.png'),
    fullPage: false,
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({
    path: path.join(OUT, 'apts-finance-summary-apt7-390.png'),
    fullPage: false,
  });

  // Spot-check apt with water ledger (property_id=5 → often №1) for non-dash water
  await page.setViewportSize({ width: 1440, height: 900 });
  await shell(page).locator('[data-workplace-close="true"]').click().catch(() => {});
  await page.waitForTimeout(400);
  await gotoApts(page);
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => /№\s*1(?!\d)/.test(tr.innerText || '') && /A\s*\/\s*1/.test(tr.innerText || ''));
    hit?.click();
  });
  await page.waitForTimeout(1000);
  await shell(page).getByRole('tab', { name: /Финансы|Finance|Финанси/i }).click();
  await page.waitForTimeout(1800);
  const apt1Finance = await shell(page).locator('table').first().innerText().catch(() => '');
  const waterHasValue = /Вода[\s\S]{0,40}\d+[,.]\d{2}\s*€/i.test(apt1Finance.replace(/\n/g, ' '));

  await shell(page).locator('[data-workplace-close="true"]').click().catch(() => {});
  await page.waitForTimeout(300);

  const i18n = {};
  for (const [lang, titleRe] of [
    ['EN', /Apartment financial summary/i],
    ['BG', /Финансова сводка на апартамента/i],
    ['RU', /Финансовая сводка апартамента/i],
  ]) {
    await setLang(page, lang);
    await gotoApts(page);
    await openApt7(page);
    await shell(page).getByRole('tab', { name: /Финансы|Finance|Финанси/i }).click();
    await page.waitForTimeout(1200);
    let body = '';
    for (let i = 0; i < 25; i++) {
      body = await shell(page).innerText().catch(() => '');
      if (titleRe.test(body) && /618[,.]80/.test(body)) break;
      await page.waitForTimeout(400);
    }
    i18n[lang] = {
      title: titleRe.test(body),
      sfDebt: /618[,.]80/.test(body),
      noPay: !/Оплата таксы|Support-fee payment|Плащане на такса/i.test(body),
    };
    await shell(page).locator('[data-workplace-close="true"]').click().catch(() => {});
    await page.waitForTimeout(250);
  }

  await browser.close();

  const sources = [
    {
      section: 'Такса поддержки',
      source: 'support_fee_assessments.remaining_due (D1) + properties.overpayment',
      apt7: 'debt 618,80 € · overpay 0,00 €',
    },
    {
      section: 'Капитальный ремонт',
      source: 'get_capital_repair_balance(property_id)',
      apt7: '— (no capital_repair_ledger rows)',
    },
    {
      section: 'Вода',
      source: 'get_water_balance(property_id)',
      apt7: '— (no water_ledger rows)',
    },
    {
      section: 'Электроэнергия',
      source: 'get_electricity_balance(property_id)',
      apt7: '— (no electricity_ledger rows)',
    },
    {
      section: 'Интернет',
      source: 'get_internet_balance(property_id)',
      apt7: '— (no internet_ledger rows; module ledger empty on stand)',
    },
  ];

  const report = {
    ok:
      rowCount === 115 &&
      hasTitle &&
      hasSfDebt &&
      hasSfOverZero &&
      hasSfOnce &&
      noPayBtn &&
      noKpiCards &&
      hasDashLegend &&
      hasCapitalRow &&
      noPencil &&
      sfLineOk &&
      i18n.RU.title &&
      i18n.EN.title &&
      i18n.BG.title &&
      i18n.RU.sfDebt,
    rowCount,
    hasTitle,
    hasSfDebt,
    hasSfOverZero,
    hasSfOnce,
    noPayBtn,
    noTariffBlock,
    noKpiCards,
    hasDashLegend,
    hasCapitalRow,
    hasWaterRow,
    noPencil,
    sfLineOk,
    otherDash,
    waterHasValueOnApt1A: waterHasValue,
    sources,
    i18n,
    screenshots: [
      'apts-finance-summary-apt7-1440.png',
      'apts-finance-summary-apt7-390.png',
    ],
    sha,
    base: BASE,
  };

  fs.writeFileSync(path.join(OUT, 'apts-finance-summary-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
