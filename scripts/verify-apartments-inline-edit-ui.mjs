/**
 * Apartments card: Object-tab labels + inline edit (no list overlay form).
 * :3078 — view/edit in one card, cancel, failed-save keeps values, RU/BG/EN, 1440/390, 115.
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BASE = process.env.BOOK_BASE_URL || 'http://127.0.0.1:3078';
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });
const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim().slice(0, 12);

const STATUS_BLOCK_RE = /Статус и проживание|Status and occupancy|Статус и обитаване/;
const APT_STATUS_RE = /Статус апартамента|Apartment status|Статус на апартамента/;
const OCC_MODE_RE = /Режим проживания|Occupancy mode|Режим на обитаване/;

async function login(page) {
  await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(500);
  if (/\/admin/.test(page.url())) return;
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
}

async function setLang(page, code) {
  const btn = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') });
  if (await btn.count()) {
    await btn.first().click();
    await page.waitForTimeout(400);
  }
}

async function gotoApts(page) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('квартиры')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
  await page.waitForTimeout(800);
}

async function openApt7(page) {
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => {
      const t = tr.innerText || '';
      return /№\s*7\b/.test(t) && /A\s*\/\s*1|Секция А|Section A/.test(t);
    });
    (hit || rows.find((tr) => /№\s*7\b/.test(tr.innerText || '')) || rows[0])?.click();
  });
  await page.waitForTimeout(1400);
}

function shell(page) {
  return page.locator('[data-workplace-shell="true"]');
}

async function clickCardPencil(page) {
  await shell(page).locator('button[aria-label*="Редакт"], button[aria-label*="Edit"]').first().click();
  await page.waitForTimeout(500);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await setLang(page, 'RU');
  await gotoApts(page);

  const rowCount = await page.locator('main table tbody tr').count();
  const shown115 = rowCount === 115;

  await openApt7(page);
  await shell(page).waitFor({ state: 'visible', timeout: 15000 });
  const viewBody = await shell(page).innerText();
  const viewLabelsOk =
    STATUS_BLOCK_RE.test(viewBody) &&
    APT_STATUS_RE.test(viewBody) &&
    OCC_MODE_RE.test(viewBody) &&
    !/Статус и режим\b/.test(viewBody);

  await page.screenshot({
    path: path.join(OUT, `apts-card-object-view-1440-${sha}.png`),
    fullPage: false,
  });

  await clickCardPencil(page);
  const formCount = await page.locator('#apartment-object-edit-form').count();
  const editBody = await shell(page).innerText();
  const stillCard = /Апартамент №\s*7|Apartment №\s*7/.test(editBody);
  const editLabelsOk =
    STATUS_BLOCK_RE.test(editBody) &&
    APT_STATUS_RE.test(editBody) &&
    OCC_MODE_RE.test(editBody);
  const ownerReadonly =
    /Владение редактируется только|edited only in the Property Book|редактира само в Книгата/i.test(
      editBody,
    );
  const listOverlayWhileEdit = await page.evaluate(() =>
    [...document.querySelectorAll('form')].some((f) => {
      if (f.id === 'apartment-object-edit-form') return false;
      return /Редактировать апартамент|Edit apartment|Новый апартамент|New apartment/i.test(
        f.innerText || '',
      );
    }),
  );

  await page.screenshot({
    path: path.join(OUT, `apts-card-object-edit-1440-${sha}.png`),
    fullPage: false,
  });

  // Cancel: bump floor then discard → view, original floor kept
  const floorInput = page.locator('#apartment-object-edit-form input[type="number"]').first();
  const floorBefore = await floorInput.inputValue();
  const floorBump = String(Number(floorBefore || '2') + 17);
  await floorInput.fill(floorBump);
  await shell(page).getByRole('button', { name: /Отмена|Cancel|Отмени/i }).click();
  await page.waitForTimeout(600);
  const afterCancelBody = await shell(page).innerText();
  const cancelRestoredView = (await page.locator('#apartment-object-edit-form').count()) === 0;
  const cancelDiscardedBump = !afterCancelBody.includes(floorBump);

  // Failed save keeps values + shows error (firstrun has no properties UPDATE RLS — same as legacy form)
  await clickCardPencil(page);
  const areaInput = page.locator('#apartment-object-edit-form input[type="number"]').nth(1);
  const areaBefore = await areaInput.inputValue();
  const areaBump = areaBefore
    ? (Math.round((Number(areaBefore) + 0.01) * 100) / 100).toString()
    : '61.89';
  await areaInput.fill(areaBump);
  await shell(page).getByRole('button', { name: /Сохранить|Save|Запиши/i }).click();
  await page.waitForTimeout(2000);
  const formAfterSave = await page.locator('#apartment-object-edit-form').count();
  const areaAfterSave = await areaInput.inputValue().catch(() => '');
  const errText = (await shell(page).locator('.text-danger').allTextContents()).join(' ');
  const saveFailedKeptValues =
    formAfterSave === 1 &&
    areaAfterSave === areaBump &&
    /нет прав|permission|забране|denied|ошибк|error|не удалось|failed|rights|права/i.test(
      errText || (await shell(page).innerText()),
    );
  const saveKeptCardOpen = /Апартамент №\s*7|Apartment №\s*7/.test(await shell(page).innerText());

  // Dirty close guard
  const closeBtn = shell(page).locator('[data-workplace-close="true"]');
  await closeBtn.click();
  await page.waitForTimeout(500);
  const discardDialog = await page.getByRole('dialog').filter({
    hasText: /несохранен|unsaved|незаписан|Leave without|без сохранения|без запис/i,
  }).count();
  // Continue editing
  const continueBtn = page.getByRole('button', {
    name: /Продолжить|Continue editing|Продължи|continueEditing/i,
  });
  if (await continueBtn.count()) {
    await continueBtn.first().click();
    await page.waitForTimeout(400);
  } else {
    // If dialog wording differs, cancel/dismiss leave
    const stay = page.getByRole('button', { name: /Отмена|Cancel|editing/i });
    if (await stay.count()) await stay.last().click();
  }
  const stillEditingAfterGuard = (await page.locator('#apartment-object-edit-form').count()) === 1;

  // Cancel to clean close
  await shell(page).getByRole('button', { name: /Отмена|Cancel|Отмени/i }).click();
  await page.waitForTimeout(400);

  // Mobile
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  await clickCardPencil(page);
  await page.screenshot({
    path: path.join(OUT, `apts-card-object-edit-390-${sha}.png`),
    fullPage: false,
  });
  await shell(page).getByRole('button', { name: /Отмена|Cancel|Отмени/i }).click();
  await page.waitForTimeout(400);
  await page.screenshot({
    path: path.join(OUT, `apts-card-object-view-390-${sha}.png`),
    fullPage: false,
  });
  await shell(page).locator('[data-workplace-close="true"]').click();
  await page.waitForTimeout(400);

  const i18n = {};
  for (const lang of ['EN', 'BG', 'RU']) {
    await setLang(page, lang);
    await gotoApts(page);
    await openApt7(page);
    const body = await shell(page).innerText();
    i18n[lang] = {
      block: STATUS_BLOCK_RE.test(body),
      aptStatus: APT_STATUS_RE.test(body),
      occMode: OCC_MODE_RE.test(body),
    };
    await shell(page).locator('[data-workplace-close="true"]').click();
    await page.waitForTimeout(350);
  }

  const report = {
    ok:
      shown115 &&
      viewLabelsOk &&
      stillCard &&
      formCount === 1 &&
      editLabelsOk &&
      ownerReadonly &&
      !listOverlayWhileEdit &&
      cancelRestoredView &&
      cancelDiscardedBump &&
      saveFailedKeptValues &&
      saveKeptCardOpen &&
      stillEditingAfterGuard &&
      i18n.RU.block &&
      i18n.EN.block &&
      i18n.BG.block &&
      i18n.RU.aptStatus &&
      i18n.EN.aptStatus &&
      i18n.BG.aptStatus,
    shown115,
    rowCount,
    viewLabelsOk,
    stillCard,
    formCount,
    editLabelsOk,
    ownerReadonly,
    listOverlayWhileEdit,
    cancelRestoredView,
    cancelDiscardedBump,
    saveFailedKeptValues,
    saveKeptCardOpen,
    saveErrorSample: errText.slice(0, 160),
    saveNote:
      'Save uses the same properties.update path as the legacy list form. Firstrun RLS has no UPDATE policy on properties (pre-existing); UI keeps edits and shows a clear error.',
    discardDialogSeen: discardDialog > 0,
    stillEditingAfterGuard,
    i18n,
    screenshots: [
      `apts-card-object-view-1440-${sha}.png`,
      `apts-card-object-edit-1440-${sha}.png`,
      `apts-card-object-view-390-${sha}.png`,
      `apts-card-object-edit-390-${sha}.png`,
    ],
    sha,
    base: BASE,
  };

  fs.writeFileSync(
    path.join(OUT, 'apts-inline-edit-ui-verify.json'),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
