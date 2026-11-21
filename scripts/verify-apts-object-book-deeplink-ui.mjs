/**
 * Apartments Object tab: no pencil, Book info banner, deep-link by property id.
 * :3078 — №7 (id=11) + duplicate №7 section Б (id=47); list pencil; i18n; 1440/390.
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
  await page.waitForTimeout(900);
}

function shell(page) {
  return page.locator('[data-workplace-shell="true"]');
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');
  await gotoApts(page);

  const rowCount = await page.locator('main table tbody tr').count();

  // Open №7 A/1
  await openAptBySection(page, 7, 'A / 1');
  let card = await shell(page).innerText();
  const objectTab = /Объект/.test(card);
  const noPencil =
    (await shell(page).locator('button[aria-label*="Редактир"], button[aria-label*="Edit"], button[title*="Редактир"]').count()) === 0;
  const hasBanner = /Данные объекта и собственников редактируются в Книге/.test(card);
  const hasOpenCardLink = /Открыть карточку\s*№\s*7\s*в Книге/.test(card);
  const noOldOwnersLink = !/Открыть Книгу этажной собственности\s*→/.test(card);
  const hasOwners = /Собственники\s*·\s*2/.test(card) && /Парень 1/.test(card) && /Парень 2/.test(card);
  const hasDelete = (await shell(page).locator('button[aria-label*="Удалить"], button[aria-label*="Delete"], button[aria-label*="архив"]').count()) > 0;

  await page.screenshot({
    path: path.join(OUT, `apts-object-book-banner-apt7-1440-${sha}.png`),
    fullPage: false,
  });
  // Stable name for report
  await page.screenshot({
    path: path.join(OUT, 'apts-object-book-banner-apt7-1440.png'),
    fullPage: false,
  });

  // Deep-link №7 A → Book card id=11
  await shell(page)
    .getByRole('button', { name: /Открыть карточку\s*№\s*7\s*в Книге/i })
    .click();
  await page.waitForFunction(
    () => {
      const t = document.querySelector('[data-workplace-shell="true"]')?.textContent || '';
      const url = location.href;
      return (
        /книга|book/i.test(decodeURIComponent(url)) ||
        (/Апартамент\s*№\s*7/.test(t) && (/Характеристик|Собственник|Owners|Owners/i.test(t) || /Книг/i.test(document.body.innerText)))
      );
    },
    null,
    { timeout: 60000 },
  );
  await page.waitForTimeout(1500);
  const bookShell = await shell(page).innerText().catch(() => '');
  const bookBody = await page.locator('main').innerText();
  const bookOpenedApt7 =
    /Апартамент\s*№\s*7/.test(bookShell) || /Апартамент\s*№\s*7/.test(bookBody);
  // Section A identity (not Б/В)
  const bookIsSectionA =
    /Секция\s*A|Секция\s*А|Section\s*A/i.test(bookShell) ||
    /Секция\s*A|Секция\s*А/i.test(bookBody) ||
    (/A\s*\/\s*1/.test(bookBody) && bookOpenedApt7);

  await page.screenshot({
    path: path.join(OUT, `apts-object-book-opened-apt7-1440-${sha}.png`),
    fullPage: false,
  });
  await page.screenshot({
    path: path.join(OUT, 'apts-object-book-opened-apt7-1440.png'),
    fullPage: false,
  });

  // Close Book card → back to apartments → open №7 Б/2 (id=47) via list pencil
  await shell(page).locator('[data-workplace-close="true"]').click({ force: true }).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(500);
  await gotoApts(page);
  await page.waitForTimeout(600);

  // List pencil on №7 Б / 2
  const pencilOk = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => {
      const t = tr.innerText || '';
      return /№\s*7(?!\d)/.test(t) && /Б\s*\/\s*2/.test(t);
    });
    if (!hit) return false;
    const btn = hit.querySelector('button[aria-label*="карточк"], button[aria-label*="Book"], button[aria-label*="Книг"]');
    if (!btn) {
      // fallback: first action button that is not delete
      const actions = [...hit.querySelectorAll('button')];
      const pencil = actions.find((b) => !/Удалить|Delete|архив/i.test(b.getAttribute('aria-label') || ''));
      pencil?.click();
      return Boolean(pencil);
    }
    btn.click();
    return true;
  });
  await page.waitForTimeout(2000);
  const bookAfterPencil = await shell(page).innerText().catch(() => '');
  const bookBody2 = await page.locator('main').innerText();
  const pencilOpensBook =
    pencilOk &&
    (/Апартамент\s*№\s*7/.test(bookAfterPencil) || /Апартамент\s*№\s*7/.test(bookBody2));
  const pencilIsSectionB =
    /Секция\s*Б|Section\s*B|Б\s*\/\s*2/i.test(bookAfterPencil) ||
    /Секция\s*Б|Б\s*\/\s*2/i.test(bookBody2);

  await shell(page).locator('[data-workplace-close="true"]').click({ force: true }).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(400);
  await gotoApts(page);
  await openAptBySection(page, 7, 'A / 1');

  // Ensure no separate object edit form controls
  const noObjectEditForm =
    (await page.locator('#apartment-object-edit-form').count()) === 0 &&
    !(await shell(page).locator('input[name], form#apartment-object-edit-form').count());

  // Other tab still works
  await shell(page).getByRole('tab', { name: /Проживание|Occupancy|Обитаване/i }).click();
  await page.waitForTimeout(600);
  const stayTabOk = /Проживание|Occupancy|Обитаване|Жильц|Guest|Питомец|Pet/i.test(
    await shell(page).innerText(),
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  // back to object for mobile shot
  await shell(page).getByRole('tab', { name: /Объект|Property|Обект/i }).click().catch(() => {});
  await page.waitForTimeout(500);
  await page.screenshot({
    path: path.join(OUT, 'apts-object-book-banner-apt7-390.png'),
    fullPage: false,
  });

  // i18n banner strings
  await page.setViewportSize({ width: 1440, height: 900 });
  const i18n = {};
  for (const [lang, hintRe, linkRe] of [
    ['EN', /Object and owner data are edited in the Property Book/i, /Open card\s*№\s*7\s*in the Book/i],
    ['BG', /Данните за обекта и собствениците се редактират/i, /Отвори карта\s*№\s*7\s*в Книгата/i],
    ['RU', /Данные объекта и собственников редактируются/i, /Открыть карточку\s*№\s*7\s*в Книге/i],
  ]) {
    await setLang(page, lang);
    await gotoApts(page);
    await openAptBySection(page, 7, /A|А|Section A/i.source.includes('Section') ? 'A / 1' : 'A / 1');
    let body = '';
    for (let i = 0; i < 30; i++) {
      body = await shell(page).innerText().catch(() => '');
      if (hintRe.test(body)) break;
      await page.waitForTimeout(400);
    }
    i18n[lang] = { hint: hintRe.test(body), link: linkRe.test(body), noPencil: !(await shell(page).locator('button[aria-label*="Edit"], button[aria-label*="Редактир"]').count()) };
    await shell(page).locator('[data-workplace-close="true"]').click().catch(() => {});
    await page.waitForTimeout(300);
  }

  await browser.close();

  const report = {
    ok:
      rowCount === 115 &&
      objectTab &&
      noPencil &&
      hasBanner &&
      hasOpenCardLink &&
      noOldOwnersLink &&
      hasOwners &&
      hasDelete &&
      bookOpenedApt7 &&
      bookIsSectionA &&
      pencilOpensBook &&
      pencilIsSectionB &&
      noObjectEditForm &&
      stayTabOk &&
      i18n.RU.hint &&
      i18n.EN.hint &&
      i18n.BG.hint,
    rowCount,
    objectTab,
    noPencil,
    hasBanner,
    hasOpenCardLink,
    noOldOwnersLink,
    hasOwners,
    hasDelete,
    bookOpenedApt7,
    bookIsSectionA,
    pencilOpensBook,
    pencilIsSectionB,
    noObjectEditForm,
    stayTabOk,
    editPathsChecked: [
      'card Object-tab pencil (hidden)',
      'owners-block «Открыть Книгу…» link (removed)',
      'list/mobile pencil → Book card by property id',
      'banner «Открыть карточку №N в Книге» → Book card by property id',
      'no #apartment-object-edit-form',
    ],
    i18n,
    screenshots: [
      'apts-object-book-banner-apt7-1440.png',
      'apts-object-book-opened-apt7-1440.png',
      'apts-object-book-banner-apt7-390.png',
    ],
    sha,
    base: BASE,
  };

  fs.writeFileSync(path.join(OUT, 'apts-object-book-deeplink-verify.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
