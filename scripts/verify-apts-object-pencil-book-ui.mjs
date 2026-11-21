/**
 * Apartments Object tab: header pencil + tooltip → Book card by property id.
 * No blue banner; return to apartments after Book close. Apt №1 + №7; RU/BG/EN; 1440/390.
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
        if (/Загрузка админ-панели/i.test(t)) return false;
        return true;
      },
      null,
      { timeout: 180000 },
    )
    .catch(() => {});
}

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
  await waitReady(page);
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
  await page.waitForTimeout(600);
}

async function openAptBySection(page, n, sectionHint) {
  await page.evaluate(
    ({ n: apt, hint }) => {
      const rows = [...document.querySelectorAll('main table tbody tr')];
      const hit = rows.find((tr) => {
        const t = tr.innerText || '';
        if (!new RegExp(`№\\s*${apt}(?!\\d)`).test(t)) return false;
        return hint ? t.includes(hint) : true;
      });
      (hit || rows[0])?.click();
    },
    { n, hint: sectionHint },
  );
  await page.waitForSelector('[data-workplace-shell="true"]', { timeout: 30000 });
  await waitReady(page);
  await page.waitForTimeout(700);
}

function shell(page) {
  return page.locator('[data-workplace-shell="true"]');
}

function pencilInHeader(page) {
  return shell(page).locator(
    'button[aria-label*="Редактировать в Книге"], button[aria-label*="Edit in the Property Book"], button[aria-label*="Редактирай в Книгата"]',
  );
}

async function snap(page, name) {
  const p = path.join(OUT, name);
  await page.screenshot({ path: p, fullPage: false });
  return p;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const checks = {};

  await login(page);
  await setLang(page, 'RU');
  await gotoApts(page);
  checks.rowCount115 = (await page.locator('main table tbody tr').count()) === 115;

  // --- Apt №1 ---
  await openAptBySection(page, 1, 'A / 1');
  await shell(page).getByRole('tab', { name: /Объект|Property|Обект/i }).click().catch(() => {});
  await page.waitForTimeout(400);

  const body1 = await shell(page).innerText();
  checks.apt1NoBlueBanner = !/Данные объекта и собственников редактируются в Книге/.test(body1);
  checks.apt1NoBannerCta = !/Открыть карточку\s*№\s*1\s*в Книге/.test(body1);
  checks.apt1HasObjectParams = /Параметры объекта|Object parameters|Параметри/i.test(body1);

  const pencil1 = await pencilInHeader(page);
  checks.apt1HasPencil = (await pencil1.count()) > 0;
  const label1 = checks.apt1HasPencil ? await pencil1.first().getAttribute('aria-label') : '';
  const title1 = checks.apt1HasPencil ? await pencil1.first().getAttribute('title') : '';
  checks.apt1PencilAria =
    label1 === 'Редактировать в Книге этажной собственности';
  checks.apt1PencilTitle =
    title1 === 'Редактировать в Книге этажной собственности';

  await snap(page, 'apts-object-pencil-apt1-1440.png');

  // Keyboard focus: Tab to pencil, title remains for tooltip
  if (checks.apt1HasPencil) {
    await pencil1.first().focus();
    await page.waitForTimeout(200);
    checks.apt1PencilFocusable =
      (await page.evaluate(() => document.activeElement?.getAttribute('aria-label') || '')) ===
      'Редактировать в Книге этажной собственности';
  } else {
    checks.apt1PencilFocusable = false;
  }

  await pencil1.first().click();
  await page.waitForTimeout(1500);
  await waitReady(page);
  await page.waitForFunction(
    () => {
      const t = document.querySelector('[data-workplace-shell="true"]')?.textContent || '';
      const url = decodeURIComponent(location.href);
      return /книга|book/i.test(url) || (/Апартамент\s*№\s*1/.test(t) && /Характеристик|Собственник/i.test(t));
    },
    null,
    { timeout: 60000 },
  ).catch(() => {});
  await page.waitForTimeout(1000);

  const book1 = await shell(page).innerText().catch(() => '');
  const bookBody1 = await page.locator('main').innerText();
  checks.apt1BookOpened =
    /Апартамент\s*№\s*1/.test(book1) || /Апартамент\s*№\s*1/.test(bookBody1);
  checks.apt1BookSectionA =
    /Секция\s*A|Секция\s*А|Section\s*A/i.test(book1) ||
    /Секция\s*A|Секция\s*А/i.test(bookBody1);
  checks.apt1NotBookListOnly =
    (await shell(page).count()) > 0 && checks.apt1BookOpened;

  await snap(page, 'apts-object-pencil-book-apt1-1440.png');

  // Close Book → back to apartment card
  await shell(page).locator('[data-workplace-close="true"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(1200);
  await waitReady(page);
  const afterClose1 = await shell(page).innerText().catch(() => '');
  const urlAfter1 = decodeURIComponent(page.url());
  checks.apt1ReturnToCard =
    (/квартир/i.test(urlAfter1) || /Апартамент\s*№\s*1/.test(afterClose1)) &&
    /Объект|Параметры объекта/i.test(afterClose1);
  checks.apt1NoObjectEditForm = (await page.locator('#apartment-object-edit-form').count()) === 0;

  await shell(page).locator('[data-workplace-close="true"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);

  // --- Apt №7 A/1 ---
  await gotoApts(page);
  await openAptBySection(page, 7, 'A / 1');
  const pencil7 = await pencilInHeader(page);
  checks.apt7HasPencil = (await pencil7.count()) > 0;
  await snap(page, 'apts-object-pencil-apt7-1440.png');
  await pencil7.first().click();
  await page.waitForTimeout(1500);
  await waitReady(page);
  const book7 = await shell(page).innerText().catch(() => '');
  const bookBody7 = await page.locator('main').innerText();
  checks.apt7BookOpened =
    /Апартамент\s*№\s*7/.test(book7) || /Апартамент\s*№\s*7/.test(bookBody7);
  checks.apt7BookSectionA =
    /Секция\s*A|Секция\s*А|Section\s*A/i.test(book7) ||
    /Секция\s*A|Секция\s*А/i.test(bookBody7);
  await snap(page, 'apts-object-pencil-book-apt7-1440.png');

  await shell(page).locator('[data-workplace-close="true"]').click({ force: true }).catch(() => {});
  await page.waitForTimeout(1000);
  const after7 = await shell(page).innerText().catch(() => '');
  checks.apt7ReturnToCard = /Апартамент\s*№\s*7/.test(after7);

  // Mobile 390
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await snap(page, 'apts-object-pencil-apt7-390.png');
  checks.apt7PencilMobile = (await pencilInHeader(page).count()) > 0;

  await page.setViewportSize({ width: 1440, height: 900 });

  // i18n pencil labels
  const i18n = {};
  for (const [lang, re] of [
    ['RU', /^Редактировать в Книге этажной собственности$/],
    ['EN', /^Edit in the Property Book$/],
    ['BG', /^Редактирай в Книгата за етажна собственост$/],
  ]) {
    await setLang(page, lang);
    await gotoApts(page);
    await openAptBySection(page, 1, 'A / 1');
    const btn = await pencilInHeader(page);
    let aria = '';
    let title = '';
    for (let i = 0; i < 20; i++) {
      if ((await btn.count()) > 0) {
        aria = (await btn.first().getAttribute('aria-label')) || '';
        title = (await btn.first().getAttribute('title')) || '';
        if (re.test(aria)) break;
      }
      await page.waitForTimeout(300);
    }
    const noBanner = !(
      /Данные объекта и собственников редактируются|Object and owner data are edited|Данните за обекта и собствениците се редактират/i.test(
        await shell(page).innerText(),
      )
    );
    i18n[lang] = {
      aria: re.test(aria),
      title: re.test(title),
      noBanner,
    };
    await shell(page).locator('[data-workplace-close="true"]').click().catch(() => {});
    await page.waitForTimeout(300);
  }
  checks.i18n_RU = i18n.RU.aria && i18n.RU.title && i18n.RU.noBanner;
  checks.i18n_EN = i18n.EN.aria && i18n.EN.title && i18n.EN.noBanner;
  checks.i18n_BG = i18n.BG.aria && i18n.BG.title && i18n.BG.noBanner;

  await browser.close();

  const failed = Object.entries(checks).filter(([, v]) => v !== true);
  const report = {
    ok: failed.length === 0,
    sha,
    base: BASE,
    checks,
    i18n,
    failed: failed.map(([k]) => k),
    screenshots: {
      apt1Card: 'opt/cursor-artifacts/apts-object-pencil-apt1-1440.png',
      apt1Book: 'opt/cursor-artifacts/apts-object-pencil-book-apt1-1440.png',
      apt7Card: 'opt/cursor-artifacts/apts-object-pencil-apt7-1440.png',
      apt7Book: 'opt/cursor-artifacts/apts-object-pencil-book-apt7-1440.png',
      apt7Mobile: 'opt/cursor-artifacts/apts-object-pencil-apt7-390.png',
    },
  };
  fs.writeFileSync(path.join(OUT, 'apts-object-pencil-book-ui-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
