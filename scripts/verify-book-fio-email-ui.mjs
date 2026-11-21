/**
 * Book card: natural FIO optional; email required. :3078 apt №2. No real approve.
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
  await page.waitForTimeout(1000);
  await page.evaluate((apt) => {
    const rows = [...document.querySelectorAll('main table tbody tr')];
    const hit = rows.find((tr) => {
      const t = tr.innerText || '';
      return (
        (t.includes(`№${apt}`) || t.includes(`№ ${apt}`) || new RegExp(`^\\s*${apt}\\b`).test(t)) &&
        /A\s*\/\s*1|A \/ 1|Секция А|Section A/.test(t)
      );
    });
    (hit || rows[1] || rows[0])?.click();
  }, n);
  await page.waitForTimeout(1800);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await login(page);
  await openApt(page, 2);

  const modal = page.locator('[role="dialog"]').first();
  const headerText = (await modal.innerText().catch(() => '')) || (await page.locator('body').innerText());
  const ready = /Готова к утверждению|Ready for approval|Готова за утвърждаване/.test(headerText);
  const needsClarify = /Требует уточнения|Needs clarification|Изисква уточнение/.test(
    (await modal.locator('header, [class*="header"]').first().innerText().catch(() => '')) ||
      headerText.slice(0, 800),
  );
  // Prefer badge in dialog: if ready badge present, clarify badge for THIS card is absent.
  const cardClarifyBadge = await modal
    .getByText(/Требует уточнения|Needs clarification|Изисква уточнение/)
    .count();
  const cardReadyBadge = await modal
    .getByText(/Готова к утверждению|Ready for approval|Готова за утвърждаване/)
    .count();
  const nameError =
    /Укажите имя и фамилию|Enter first and last name|Посочете име и фамилия/.test(headerText);
  const emailErrorOnLoad =
    /Укажите email|Enter owner email|Посочете email|Некорректный email|invalid email/i.test(
      headerText.slice(0, 1200),
    );

  await page.getByRole('tab', { name: /Собственники|Owners|Собственици/i }).click();
  await page.waitForTimeout(600);

  const ownersView = await page.locator('body').innerText();
  const zbigniew = /Збигнев/.test(ownersView);
  const notSpecified = /Не указано|Not specified|Не е посочено/.test(ownersView);
  const optionalHintView =
    /Необязательно; можно дополнить позже|Optional; can be completed later|Незадължително; може да се допълни/.test(
      ownersView,
    );

  await page.screenshot({
    path: path.join(OUT, `book-fio-apt2-owners-view-1440-${sha}.png`),
    fullPage: false,
  });

  const editBtn = page
    .locator('button[aria-label*="Редакт"], button[aria-label*="Edit"], button:has-text("Редактировать")')
    .first();
  if (await editBtn.count()) await editBtn.click();
  await page.waitForTimeout(500);

  const ownersEdit = await page.locator('body').innerText();
  const optionalHintEdit =
    /Необязательно; можно дополнить позже|Optional; can be completed later|Незадължително; може да се допълни/.test(
      ownersEdit,
    );
  const nameWarnClass = await page
    .locator('[data-book-field="owner_name"].ring-amber, [data-book-field="owner_name"] .text-amber, [data-book-field="owner_name"] .text-danger')
    .count();
  const emailField = page.locator('[data-book-field="email"]').first();
  const emailVal = await emailField.inputValue().catch(() => '');

  await page.screenshot({
    path: path.join(OUT, `book-fio-apt2-owners-edit-optional-1440-${sha}.png`),
    fullPage: false,
  });

  // Mock empty email → should show email error + counter
  await emailField.fill('');
  await page.waitForTimeout(400);
  const afterClear = await page.locator('body').innerText();
  const emailRequiredHint =
    /Укажите email|Enter owner email|Посочете email|Не указан email/i.test(afterClear);
  const counterAfter =
    /До утверждения:\s*1\s*пол|Before approval:\s*1\s*field|До утвърждаване:\s*1\s*пол/.test(
      afterClear,
    );

  await page.screenshot({
    path: path.join(OUT, `book-fio-apt2-email-required-1440-${sha}.png`),
    fullPage: false,
  });

  // Invalid format
  await emailField.fill('bad-email');
  await page.waitForTimeout(400);
  const afterBad = await page.locator('body').innerText();
  const emailInvalidHint =
    /корректный email|valid email|валиден email|Некорректный email|invalid email/i.test(afterBad);

  await page.screenshot({
    path: path.join(OUT, `book-fio-apt2-email-invalid-1440-${sha}.png`),
    fullPage: false,
  });

  // Restore email without saving
  await emailField.fill(emailVal || '2@i.ua');
  await page.waitForTimeout(300);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.screenshot({
    path: path.join(OUT, `book-fio-apt2-owners-390-${sha}.png`),
    fullPage: false,
  });

  const report = {
    ok:
      (ready || cardReadyBadge > 0) &&
      cardClarifyBadge === 0 &&
      !nameError &&
      zbigniew &&
      notSpecified &&
      optionalHintEdit &&
      emailRequiredHint &&
      counterAfter &&
      emailInvalidHint &&
      nameWarnClass === 0,
    ready: ready || cardReadyBadge > 0,
    needsClarify: cardClarifyBadge > 0,
    cardReadyBadge,
    cardClarifyBadge,
    nameError,
    emailErrorOnLoad,
    zbigniew,
    notSpecified,
    optionalHintView,
    optionalHintEdit,
    nameWarnClass,
    emailRequiredHint,
    counterAfter,
    emailInvalidHint,
    priorBlocker: 'natural_name_required (empty first/last on owner 356)',
    shots: [
      path.resolve(OUT, `book-fio-apt2-owners-view-1440-${sha}.png`),
      path.resolve(OUT, `book-fio-apt2-owners-edit-optional-1440-${sha}.png`),
      path.resolve(OUT, `book-fio-apt2-email-required-1440-${sha}.png`),
      path.resolve(OUT, `book-fio-apt2-email-invalid-1440-${sha}.png`),
      path.resolve(OUT, `book-fio-apt2-owners-390-${sha}.png`),
    ],
    head: sha,
  };
  fs.writeFileSync(path.join(OUT, 'book-fio-email-ui-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  await browser.close();
  if (!report.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
