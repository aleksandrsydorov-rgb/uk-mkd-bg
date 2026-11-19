/**
 * Verify visible «Оплата / Payment / Плащане» header on register-payment columns (:3078).
 * Read-only — does not submit payments.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const results = [];

function note(check, ok, detail = '') {
  results.push({ check, ok, detail });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, detail || '');
}

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('input[type="email"]', { timeout: 30000 });
  await page.locator('input[type="email"]').first().fill(EMAIL);
  await page.locator('input[type="password"]').first().fill(PASS);
  await Promise.all([
    page.waitForURL(/\/admin/, { timeout: 90000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
}

async function setLang(page, code) {
  const btn = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') }).first();
  if (await btn.count()) {
    await btn.click();
    await page.waitForTimeout(400);
  }
}

async function openFinance(page, section) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent(section)}&tab=finance`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2000);
}

async function headersOf(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('main table thead th')].map((th) =>
      (th.textContent || '').trim().replace(/\s+/g, ' '),
    ),
  );
}

async function paymentHeaderOk(page, expected) {
  const ths = await headersOf(page);
  const last = ths[ths.length - 1] || '';
  const hasExpected = ths.some((h) => h === expected || h.toLowerCase() === expected.toLowerCase());
  const payBtns = await page.evaluate(() =>
    [...document.querySelectorAll('main button[aria-label]')].filter((b) =>
      /оплат|payment|плащ/i.test(b.getAttribute('aria-label') || ''),
    ).length,
  );
  const hScroll = await page.evaluate(() => {
    const table = document.querySelector('main table');
    const shell = table?.parentElement;
    return shell ? shell.scrollWidth > shell.clientWidth + 4 : false;
  });
  return { ths, last, hasExpected, payBtns, hScroll };
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await login(page);

    const screens = [
      { section: 'вода', label: 'Finance → Water' },
      { section: 'электроэнергия', label: 'Finance → Electricity' },
      { section: 'интернет', label: 'Finance → Internet' },
    ];

    for (const s of screens) {
      await openFinance(page, s.section);
      await setLang(page, 'RU');
      const ru = await paymentHeaderOk(page, 'Оплата');
      note(`${s.label} RU header Оплата`, ru.hasExpected && ru.payBtns > 0, ru.ths.join(' | '));
      note(`${s.label} no h-scroll`, !ru.hScroll);
      if (s.section === 'интернет') {
        await page.screenshot({
          path: path.join(OUT, 'payment-col-header-internet-1440-ru.png'),
          fullPage: false,
        });
      }
    }

    // Utilities → Water → Payments (shared workplace)
    await page.goto(`${BASE}/admin?section=${encodeURIComponent('вода')}&tab=payments`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await page.waitForTimeout(2000);
    await setLang(page, 'RU');
    const utilPay = await paymentHeaderOk(page, 'Оплата');
    note('Utilities → Water → Payments RU Оплата', utilPay.hasExpected && utilPay.payBtns > 0, utilPay.ths.join(' | '));

    // EN / BG on internet finance
    await openFinance(page, 'интернет');
    await setLang(page, 'EN');
    const en = await paymentHeaderOk(page, 'Payment');
    note('Internet EN Payment', en.hasExpected, en.ths.slice(-3).join(' | '));
    const ariaEn = await page.evaluate(() => {
      const b = document.querySelector('main table tbody tr button[aria-label]');
      return b?.getAttribute('aria-label') || '';
    });
    note('Internet EN aria remains Register payment', /register payment/i.test(ariaEn), ariaEn);

    await setLang(page, 'BG');
    const bg = await paymentHeaderOk(page, 'Плащане');
    note('Internet BG Плащане', bg.hasExpected, bg.ths.slice(-3).join(' | '));
    const ariaBg = await page.evaluate(() => {
      const b = document.querySelector('main table tbody tr button[aria-label]');
      return b?.getAttribute('aria-label') || '';
    });
    note('Internet BG aria remains Регистриране', /Регистриране на плащане/i.test(ariaBg), ariaBg);

    await page.screenshot({
      path: path.join(OUT, 'payment-col-header-internet-1440-bg.png'),
      fullPage: false,
    });

    // Desktop header crop (internet finance RU) — scroll to top
    await openFinance(page, 'интернет');
    await setLang(page, 'RU');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(500);
    await page.screenshot({
      path: path.join(OUT, 'payment-col-header-internet-1440-ru.png'),
      fullPage: false,
    });

    // Mobile: stacked cards still show pay icon (no column header required)
    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await login(mobile);
    await mobile.goto(`${BASE}/admin?section=${encodeURIComponent('интернет')}&tab=finance`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await mobile.waitForSelector('main ul > li, main table tbody tr', { timeout: 30000 }).catch(() => {});
    await mobile.waitForTimeout(2500);
    const mob = await mobile.evaluate(() => {
      const cards = document.querySelectorAll('main ul > li').length;
      const rows = document.querySelectorAll('main table tbody tr').length;
      const pay = [...document.querySelectorAll('main button[aria-label]')].filter((b) =>
        /оплат|payment|плащ/i.test(b.getAttribute('aria-label') || ''),
      ).length;
      return { cards, rows, pay };
    });
    note(
      'mobile internet pay icons',
      (mob.cards >= 50 || mob.rows >= 50) && mob.pay >= 50,
      JSON.stringify(mob),
    );
    await mobile.screenshot({
      path: path.join(OUT, 'payment-col-header-internet-390.png'),
      fullPage: false,
    });

    // i18n keys
    const messages = fs.readFileSync(path.resolve('src/i18n/messages.ts'), 'utf8');
    note(
      'i18n utilRegColPayment RU/EN/BG',
      messages.includes("utilRegColPayment: 'Оплата'") &&
        messages.includes("utilRegColPayment: 'Payment'") &&
        messages.includes("utilRegColPayment: 'Плащане'"),
    );
    note(
      'i18n recordPayment unchanged',
      messages.includes("recordPayment: 'Зарегистрировать оплату'") &&
        messages.includes("recordPayment: 'Register payment'") &&
        messages.includes("recordPayment: 'Регистриране на плащане'"),
    );

    fs.writeFileSync(path.join(OUT, 'payment-col-header-verify.json'), JSON.stringify(results, null, 2));
    const failed = results.filter((r) => !r.ok).length;
    console.log('SUMMARY', { total: results.length, failed });
    process.exit(failed ? 1 : 0);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
