/**
 * Verify Reporting workplace redesign on :3078.
 * Opens each of 9 reports, checks filters + locales; no PDF file assert beyond button presence.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

const NAV_RU = [
  'Сводка по дому',
  'Реестр апартаментов',
  'Такса: сводка',
  'Такса: задолженность',
  'Движения таксы',
  'Капитальный ремонт',
  'Коммунальные услуги',
  'Расходы УК',
  'Заявки',
];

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
  await page.waitForTimeout(1200);
}

async function switchLocale(page, code) {
  const btn = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') }).first();
  if ((await btn.count()) > 0) {
    await btn.click();
    await page.waitForTimeout(700);
    await waitReady(page);
  }
}

async function main() {
  const checks = {};
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await switchLocale(page, 'RU');
  await openReports(page);

  const body = await page.evaluate(() => document.body.innerText);
  // Old layout listed every report as a card with its own download — now one PDF for the open report.
  checks.singlePdfButton =
    (await page.getByRole('button', { name: /Скачать PDF|Download PDF|Изтегли PDF/i }).count()) === 1;
  checks.hasNavHeading = /Отчёты/i.test(body);
  checks.hasDisplaySettings = /Настройки отображения/i.test(body);
  checks.hasDebtNote = /Общий долг не суммируется|общего долга|разную модель/i.test(body);
  checks.hasPdfButton = checks.singlePdfButton;

  const reportNav = page.locator('nav[aria-label="Отчёты"], nav[aria-label="Reports"], nav[aria-label="Отчети"]');
  const navResults = {};
  for (const label of NAV_RU) {
    const btn = reportNav.getByRole('button', { name: label }).first();
    const present = (await btn.count()) > 0;
    if (present) {
      await btn.click();
      await page.waitForTimeout(600);
      await waitReady(page);
      const text = await page.evaluate(() => document.body.innerText);
      const titleVisible =
        text.includes(label) ||
        text.includes(label.replace('Такса: сводка', 'Такса поддержки — сводка')) ||
        text.includes(label.replace('Такса: задолженность', 'Такса поддержки — задолженность')) ||
        text.includes(label.replace('Реестр апартаментов', 'Реестр апартаментов (по категориям)'));
      const pdf =
        (await page.getByRole('button', { name: /Скачать PDF|Download PDF|Изтегли PDF/i }).count()) > 0;
      const year = (await page.locator('select').count()) > 0;
      navResults[label] = { present, titleVisible, pdf, year };
    } else {
      navResults[label] = { present: false };
    }
  }
  checks.allNineNav = NAV_RU.every((l) => navResults[l]?.present);
  checks.eachOpens = NAV_RU.every((l) => navResults[l]?.present && navResults[l]?.pdf && navResults[l]?.titleVisible);
  checks.navDetail = navResults;

  // Filter persistence: set year on summary, switch away and back
  await reportNav.getByRole('button', { name: 'Сводка по дому' }).click();
  await page.waitForTimeout(700);
  await waitReady(page);
  const yearSelect = page.locator('select').first();
  await yearSelect.waitFor({ state: 'visible', timeout: 30000 });
  const yearOptions = await yearSelect.locator('option').evaluateAll((opts) =>
    opts.map((o) => ({ value: o.value, label: o.textContent?.trim() || '' })),
  );
  const alt = yearOptions.find((y) => y.value !== '2026') || yearOptions[1] || yearOptions[0];
  if (alt) await yearSelect.selectOption(alt.value);
  const yearAfter = await yearSelect.inputValue();
  await reportNav.getByRole('button', { name: 'Заявки' }).click();
  await page.waitForTimeout(600);
  await reportNav.getByRole('button', { name: 'Сводка по дому' }).click();
  await page.waitForTimeout(700);
  const yearBack = await page.locator('select').first().inputValue();
  checks.filterPersists = yearBack === yearAfter && Boolean(yearAfter);

  // Expenses shows budget category, not apartment
  await reportNav.getByRole('button', { name: 'Расходы УК' }).click();
  await page.waitForTimeout(700);
  const expText = await page.evaluate(() => document.body.innerText);
  checks.expensesHasCategory = /стать|категор|Budget|перо|Стат/i.test(expText);
  // Apartment filter label only when that select is shown
  checks.expensesNoAptFilter = !/Апартамент\nВсе апартаменты/i.test(expText);

  await page.screenshot({ path: path.join(OUT, 'reports-workplace-1440.png'), fullPage: false });

  await reportNav.getByRole('button', { name: 'Сводка по дому' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'reports-summary-1440.png'), fullPage: false });

  await switchLocale(page, 'EN');
  await openReports(page);
  const en = await page.evaluate(() => document.body.innerText);
  checks.enReports = /Reports|Building summary|Download PDF/i.test(en);
  await page.screenshot({ path: path.join(OUT, 'reports-workplace-1440-en.png'), fullPage: false });

  await switchLocale(page, 'BG');
  await openReports(page);
  const bg = await page.evaluate(() => document.body.innerText);
  checks.bgReports = /Отчети|Обобщение|Изтегли PDF/i.test(bg);
  await page.screenshot({ path: path.join(OUT, 'reports-workplace-1440-bg.png'), fullPage: false });

  await switchLocale(page, 'RU');
  await page.setViewportSize({ width: 390, height: 844 });
  await openReports(page);
  checks.mobileNav =
    (await page.locator('nav').getByRole('button', { name: 'Сводка по дому' }).count()) > 0 &&
    /Настройки отображения|Показатели/i.test(await page.evaluate(() => document.body.innerText));
  await page.screenshot({ path: path.join(OUT, 'reports-workplace-390.png'), fullPage: false });

  await browser.close();

  const failed = Object.entries(checks)
    .filter(([k, v]) => k === 'navDetail' ? false : !v)
    .map(([k]) => k);

  const result = {
    ok: failed.length === 0,
    sha,
    checks,
    failed,
    shots: [
      'opt/cursor-artifacts/reports-workplace-1440.png',
      'opt/cursor-artifacts/reports-summary-1440.png',
      'opt/cursor-artifacts/reports-workplace-1440-en.png',
      'opt/cursor-artifacts/reports-workplace-1440-bg.png',
      'opt/cursor-artifacts/reports-workplace-390.png',
    ],
    filesChanged: [
      'src/components/AdminReports.tsx',
      'src/i18n/messages.ts',
      'scripts/verify-reports-workplace-ux.mjs',
    ],
  };
  console.log(JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(OUT, 'reports-workplace-verify.json'), JSON.stringify(result, null, 2));
  process.exit(failed.length === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
