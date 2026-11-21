/**
 * Book card ready-state sequence + stale-version UX on :3078 (apt 2).
 * No real approve. Save path may write then we restore via reload (mock-safe checks).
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
  await page.waitForTimeout(600);
  if (/\/admin/.test(page.url())) return;
  await page.locator('input[type="email"]').first().fill('admin@e2e.local');
  await page.locator('input[type="password"]').first().fill('AcceptNotify-3078!');
  await page.locator('button[type="submit"]').first().click();
  await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
}

async function openApt(page, n) {
  await page.goto(`${BASE}/admin?section=${encodeURIComponent('книга')}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.waitForSelector('main table tbody tr', { state: 'attached', timeout: 45000 });
  await page.waitForTimeout(900);
  await page.evaluate((apt) => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => {
      const t = tr.innerText || '';
      return (
        (t.includes(`№${apt}`) || t.includes(`№ ${apt}`) || new RegExp(`^\\s*${apt}\\b`).test(t)) &&
        /A\s*\/\s*1|A \/ 1/.test(t)
      );
    });
    (hit || rows[0])?.click();
  }, n);
  await page.waitForTimeout(1600);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await openApt(page, 2);

  const body0 = await page.locator('body').innerText();
  const needsClarify = /Требует уточнения|Needs clarification|Изисква уточнение/.test(body0);
  const oneField = /До утверждения:\s*1\s*пол|Before approval:\s*1\s*field|До утвърждаване:\s*1\s*пол/.test(
    body0,
  );
  const jump = /К первому полю|To first field|Към първото поле/.test(body0);
  const nameHint =
    /укажите имя|Enter (first|given)|Посочете име|имя и фамили|first and last/i.test(body0) ||
    /Не указан[оы].*имя|natural_name|Имя/i.test(body0);

  await page.screenshot({
    path: path.join(OUT, `book-ready-apt2-clarify-1440-${sha}.png`),
    fullPage: false,
  });

  // Edit: save disabled when clean
  const editBtn = page.locator('button[aria-label*="Редакт"], button[aria-label*="Edit"]').first();
  if (await editBtn.count()) await editBtn.click();
  await page.waitForTimeout(500);
  const bodyEdit = await page.locator('body').innerText();
  const noChanges = /Изменений нет|No unsaved changes|Няма незапазени/.test(bodyEdit);
  const saveBtn = page.getByRole('button', { name: /Сохранить|Save|Запиши/i }).last();
  const saveDisabled = await saveBtn.isDisabled();

  await page.screenshot({
    path: path.join(OUT, `book-ready-apt2-clean-save-disabled-1440-${sha}.png`),
    fullPage: false,
  });

  // Jump to first field / owners name
  const jumpBtn = page.getByRole('button', { name: /К первому полю|To first field|Към първото поле/i });
  if (await jumpBtn.count()) {
    await jumpBtn.click();
    await page.waitForTimeout(700);
  } else {
    await page.getByRole('tab', { name: /Собственники|Owners|Собственици/i }).click();
    await page.waitForTimeout(500);
  }
  const ownersBody = await page.locator('body').innerText();
  const shareLabel = /Доля владения апартаментом|Apartment ownership share|Дял на собственост върху апартамента/.test(
    ownersBody,
  );
  const sumLabel =
    /Сумма долей владения апартаментом|Sum of apartment ownership shares|Сума на дяловете на собственост/.test(
      ownersBody,
    );
  const nameFieldWarn = await page.locator('[data-book-field="owner_name"]').count();

  await page.screenshot({
    path: path.join(OUT, `book-ready-apt2-name-field-1440-${sha}.png`),
    fullPage: false,
  });

  // Mobile
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({
    path: path.join(OUT, `book-ready-apt2-clarify-390-${sha}.png`),
    fullPage: false,
  });

  const report = {
    ok: needsClarify && oneField && saveDisabled && noChanges && shareLabel && sumLabel,
    needsClarify,
    oneField,
    jump,
    nameHint: nameHint || nameFieldWarn > 0,
    nameFieldWarn,
    noChanges,
    saveDisabled,
    shareLabel,
    sumLabel,
    shots: [
      path.resolve(OUT, `book-ready-apt2-clarify-1440-${sha}.png`),
      path.resolve(OUT, `book-ready-apt2-clean-save-disabled-1440-${sha}.png`),
      path.resolve(OUT, `book-ready-apt2-name-field-1440-${sha}.png`),
      path.resolve(OUT, `book-ready-apt2-clarify-390-${sha}.png`),
    ],
    head: sha,
    conflictRootCause:
      'saveCard called admin_save_property_book_card_owners with p_expected_version=cardVersion; RPC bumps book_card_version but client did not update cardVersion → second save (even with «Изменений нет» + enabled Save) raised stale_card_version → mapped to common.errConflict («другим пользователем»).',
    apt2Blocker: 'natural_name_required (first_name/last_name empty on owner id 356, property 6)',
  };
  fs.writeFileSync(path.join(OUT, 'book-ready-states-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
