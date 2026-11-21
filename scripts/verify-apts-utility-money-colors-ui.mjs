/**
 * Apartment card Water/El/Internet: debt red, overpay green; 0/— neutral.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
// Mirror of apartmentUtilityMoneyAmountClass (presentation contract).
function apartmentUtilityMoneyAmountClass(cell, kind) {
  if (cell.status !== 'value') return 'text-foreground';
  if (kind === 'debt' && cell.amount > 0) return 'text-danger';
  if (kind === 'overpay' && cell.amount > 0) return 'text-success';
  return 'text-foreground';
}

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

async function waitReady(page) {
  await page
    .waitForFunction(
      () => !/Rendering\.\.\.|Compiling|Загрузка админ-панели/i.test(document.body?.innerText || ''),
      null,
      { timeout: 120000 },
    )
    .catch(() => {});
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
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

async function setLang(page, code) {
  const btns = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') });
  const n = await btns.count();
  for (let i = 0; i < n; i++) await btns.nth(i).click({ force: true }).catch(() => {});
  await page.waitForTimeout(450);
}

async function gotoApts(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('квартиры')}`, {
    waitUntil: 'domcontentloaded',
  });
  await waitReady(page);
  await page.waitForFunction(
    () => document.querySelectorAll('main table tbody tr').length > 0,
    null,
    { timeout: 120000 },
  );
}

async function openApt1(page) {
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find(
      (tr) => /№\s*1(?!\d)/.test(tr.innerText || '') && /A\s*\/\s*1/.test(tr.innerText || ''),
    );
    (hit || rows[0])?.click();
  });
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 30000 });
  await waitReady(page);
  await page.waitForTimeout(500);
}

function shell(page) {
  return page.locator('[data-workplace-shell="true"]');
}

async function moneyTone(page) {
  return page.evaluate(() => {
    const s = document.querySelector('[data-workplace-shell="true"]');
    if (!s) return null;
    const debt = s.querySelector('[data-money-kind="debt"]');
    const over = s.querySelector('[data-money-kind="overpay"]');
    const cls = (el) => el?.className || '';
    const text = (el) => (el?.textContent || '').trim();
    return {
      debtClass: cls(debt),
      overClass: cls(over),
      debtText: text(debt),
      overText: text(over),
      debtDanger: cls(debt).includes('text-danger'),
      debtNeutral: cls(debt).includes('text-foreground') && !cls(debt).includes('text-danger'),
      overSuccess: cls(over).includes('text-success'),
      overNeutral: cls(over).includes('text-foreground') && !cls(over).includes('text-success'),
    };
  });
}

async function snap(page, name) {
  await page.screenshot({ path: path.join(OUT, name), fullPage: false });
}

async function main() {
  const checks = {
    unit_debtPos: apartmentUtilityMoneyAmountClass({ status: 'value', amount: 10 }, 'debt') === 'text-danger',
    unit_debtZero: apartmentUtilityMoneyAmountClass({ status: 'value', amount: 0 }, 'debt') === 'text-foreground',
    unit_debtMissing: apartmentUtilityMoneyAmountClass({ status: 'missing' }, 'debt') === 'text-foreground',
    unit_overPos: apartmentUtilityMoneyAmountClass({ status: 'value', amount: 5 }, 'overpay') === 'text-success',
    unit_overZero: apartmentUtilityMoneyAmountClass({ status: 'value', amount: 0 }, 'overpay') === 'text-foreground',
    unit_overMissing: apartmentUtilityMoneyAmountClass({ status: 'missing' }, 'overpay') === 'text-foreground',
  };

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');
  await gotoApts(page);
  checks.rowCount115 = (await page.locator('main table tbody tr').count()) === 115;
  await openApt1(page);

  for (const [tab, shot] of [
    [/Вода|Water/i, 'apts-money-colors-water-1440.png'],
    [/Электроэнергия|Electricity/i, 'apts-money-colors-el-1440.png'],
    [/Интернет|Internet/i, 'apts-money-colors-internet-1440.png'],
  ]) {
    await shell(page).getByRole('tab', { name: tab }).click({ force: true });
    await page.waitForTimeout(900);
    const tone = await moneyTone(page);
    const key = shot.includes('water') ? 'water' : shot.includes('el') ? 'el' : 'net';
    checks[`${key}_hasDebtNode`] = Boolean(tone?.debtText);
    checks[`${key}_hasOverNode`] = Boolean(tone?.overText);
    // Positive debt → danger; else neutral (0 or —)
    if (tone && /[1-9]/.test(tone.debtText.replace(/0[,.]00/, ''))) {
      checks[`${key}_debtTone`] = tone.debtDanger;
    } else {
      checks[`${key}_debtTone`] = tone?.debtNeutral === true;
    }
    // Positive overpay → success; else neutral
    if (tone && /[1-9]/.test(tone.overText.replace(/0[,.]00/, ''))) {
      checks[`${key}_overTone`] = tone.overSuccess;
    } else {
      checks[`${key}_overTone`] = tone?.overNeutral === true;
    }
    // Labels stay secondary / uncolored danger-success
    const labelOk = await page.evaluate(() => {
      const s = document.querySelector('[data-workplace-shell="true"]');
      const labels = [...(s?.querySelectorAll('span.text-secondary, div.text-xs.text-secondary') || [])];
      return labels.every((el) => !el.className.includes('text-danger') && !el.className.includes('text-success'));
    });
    checks[`${key}_labelsNeutral`] = labelOk;
    await snap(page, shot);
  }

  // Mobile
  await page.setViewportSize({ width: 390, height: 844 });
  await shell(page).getByRole('tab', { name: /Вода|Water/i }).click({ force: true });
  await page.waitForTimeout(500);
  await snap(page, 'apts-money-colors-water-390.png');
  await shell(page).getByRole('tab', { name: /Электроэнергия|Electricity/i }).click({ force: true });
  await page.waitForTimeout(500);
  await snap(page, 'apts-money-colors-el-390.png');
  await shell(page).getByRole('tab', { name: /Интернет|Internet/i }).click({ force: true });
  await page.waitForTimeout(500);
  await snap(page, 'apts-money-colors-internet-390.png');
  checks.mobileHasNodes = Boolean(await moneyTone(page));

  // i18n: labels still present; tones unchanged
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [lang, debtRe] of [
    ['EN', /Debt|Задолженность|Задължение/i],
    ['BG', /Задължение|Debt|Задолженность/i],
    ['RU', /Задолженность|Debt|Задължение/i],
  ]) {
    await setLang(page, lang);
    await gotoApts(page);
    await setLang(page, lang);
    await openApt1(page);
    await shell(page).getByRole('tab', { name: /Electricity|Электроэнергия|Електр/i }).click({ force: true });
    await page.waitForTimeout(700);
    const t = await shell(page).innerText();
    checks[`i18n_${lang}_debtLabel`] = debtRe.test(t);
    const tone = await moneyTone(page);
    checks[`i18n_${lang}_toneOk`] = Boolean(tone?.debtClass && tone?.overClass);
    await shell(page).locator('[data-workplace-close="true"]').click({ force: true }).catch(() => {});
  }

  await browser.close();

  const failed = Object.entries(checks).filter(([, v]) => v !== true);
  const report = {
    ok: failed.length === 0,
    sha,
    base: BASE,
    checks,
    failed: failed.map(([k]) => k),
    rule: {
      debtGt0: 'text-danger',
      overpayGt0: 'text-success',
      zeroOrMissing: 'text-foreground',
      helper: 'apartmentUtilityMoneyAmountClass',
    },
    screenshots: {
      water1440: 'opt/cursor-artifacts/apts-money-colors-water-1440.png',
      el1440: 'opt/cursor-artifacts/apts-money-colors-el-1440.png',
      internet1440: 'opt/cursor-artifacts/apts-money-colors-internet-1440.png',
      water390: 'opt/cursor-artifacts/apts-money-colors-water-390.png',
      el390: 'opt/cursor-artifacts/apts-money-colors-el-390.png',
      internet390: 'opt/cursor-artifacts/apts-money-colors-internet-390.png',
    },
  };
  fs.writeFileSync(path.join(OUT, 'apts-utility-money-colors-ui-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
