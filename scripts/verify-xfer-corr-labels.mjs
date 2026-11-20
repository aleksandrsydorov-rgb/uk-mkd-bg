/**
 * Book-correction form labels/hints accept on :3078. No real save.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const SECTION = encodeURIComponent('смены');
const OUT = path.resolve('opt/cursor-artifacts');
fs.mkdirSync(OUT, { recursive: true });

const results = [];
function note(check, ok, detail = '') {
  results.push({ check, ok, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
  console.log(`${ok ? 'OK' : 'FAIL'} ${check}`, typeof detail === 'string' ? detail : JSON.stringify(detail));
}

async function login(page) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await page.goto(`${BASE}/#resident-login`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForTimeout(700);
      if (/\/admin/.test(page.url())) {
        await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 30000 });
        return;
      }
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await page.locator('button[type="submit"]').first().click();
      await page.waitForFunction(() => /\/admin/.test(location.href), null, { timeout: 90000 });
      await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 60000 });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(1500);
    }
  }
}

async function setLocale(page, code) {
  const btn = page.getByRole('button', { name: new RegExp(`^${code}$`, 'i') }).first();
  if (await btn.count()) await btn.click({ force: true });
  await page.waitForTimeout(400);
}

async function gotoCorrection(page) {
  await page.goto(`${BASE}/admin?section=${SECTION}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2500);
  await page
    .getByRole('tab', {
      name: /Исправить данные в Книге|Correct data in the Book|Correct Book data|Поправи данни в Книгата|Коригиране/i,
    })
    .click();
  await page.waitForTimeout(800);
}

async function pickApt(page) {
  const combo = page.locator('[role="combobox"]').first();
  await combo.click();
  await combo.fill('1');
  await page.waitForTimeout(400);
  const opts = page.locator('[role="listbox"] [role="option"]');
  const n = await opts.count();
  if (n < 2) throw new Error(`expected apartment options, got ${n}`);
  await opts.nth(1).click();
  await page.waitForTimeout(700);
  return combo;
}

async function main() {
  const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
    const page = await context.newPage();
    await login(page);
    await setLocale(page, 'RU');
    await gotoCorrection(page);
    await pickApt(page);

    const labelTexts = (await page.locator('form label').allTextContents())
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    note(
      'has_owner_type_label',
      labelTexts.some((l) => /Тип собственника|Owner type|Вид собственик/i.test(l)),
      labelTexts.slice(0, 20)
    );
    note(
      'has_name_parts_labels',
      labelTexts.some((l) => l.startsWith('Имя') || l.startsWith('First name') || l.startsWith('Име')) &&
        labelTexts.some((l) => /Отчество|Middle name|Бащино|Презиме/i.test(l)) &&
        labelTexts.some((l) => l.startsWith('Фамилия') || l.startsWith('Last name')),
      labelTexts.filter((l) => /Имя|Фамилия|Отчество|First name|Last name|Middle|Име|Презиме|Бащино/i.test(l))
    );
    note(
      'has_email_share_ideal_labels',
      labelTexts.some((l) => /Email|Имейл/i.test(l)) &&
        labelTexts.some((l) => /Доля|Share|Дял/i.test(l)) &&
        labelTexts.some((l) => /Идеальн|Ideal|Идеалн/i.test(l)),
      labelTexts.filter((l) => /Email|Доля|Идеальн|Share|Ideal|Дял|Имейл/i.test(l))
    );
    note(
      'has_reason_and_apartment_labels',
      labelTexts.some((l) => /Причина коррекции|Correction reason|Причина за корекция/i.test(l)) &&
        labelTexts.some((l) => /апартамент|apartment|апартамент/i.test(l)),
      labelTexts.filter((l) => /Причина|апартамент|Correction|apartment/i.test(l))
    );

    const summary = page.locator('div').filter({
      hasText: /Сумма долей собственности должна быть 100%|Ownership shares must total 100%|Сборът на дяловете трябва да е 100%/i,
    });
    const summaryBefore =
      (await summary.count()) > 0 && (await summary.first().isVisible().catch(() => false));
    note('summary_hidden_before_submit', !summaryBefore, { summaryBefore });

    const shareHint = page.locator('#xfer-share-hint-0');
    const idealHint = page.locator('#xfer-ideal-hint-0');
    note('share_hint_visible_when_filled', (await shareHint.count()) > 0 && (await shareHint.isVisible()), await shareHint.textContent().catch(() => ''));
    note('ideal_hint_visible_when_filled', (await idealHint.count()) > 0 && (await idealHint.isVisible()), await idealHint.textContent().catch(() => ''));

    const shareInput = page.locator('#xfer-owner-0-share');
    const described = (await shareInput.getAttribute('aria-describedby')) || '';
    note('aria_describedby_share', described.includes('xfer-share-hint-0'), described);

    await page.screenshot({ path: path.join(OUT, 'xfer-corr-labels-after.png'), fullPage: false });

    // Force invalid share so roster summary can appear after attempt (no real save)
    await page.locator('#xfer-owner-0-share').fill('0');
    await page.waitForTimeout(200);
    await page
      .getByRole('button', { name: /Применить коррекцию|Apply correction|Приложи корекция/i })
      .click({ force: true });
    await page.waitForTimeout(800);
    const summaryBox = page.locator('.border-danger\\/25.bg-danger-bg, [class*="border-danger"]').filter({
      hasText: /100%|идеальн|ideal|дял|share|Заполните|Fill name|Попълнете/i,
    });
    const summaryAfter =
      (await summaryBox.count()) > 0 && (await summaryBox.first().isVisible().catch(() => false));
    const fieldShareErr = page.locator('#xfer-owner-0-share-err');
    const fieldErrVisible =
      (await fieldShareErr.count()) > 0 && (await fieldShareErr.isVisible().catch(() => false));
    note('summary_shown_after_submit_attempt', summaryAfter || fieldErrVisible, {
      summaryAfter,
      fieldErrVisible,
      fieldErrText: (await fieldShareErr.textContent().catch(() => '')) || '',
    });
    await page.screenshot({ path: path.join(OUT, 'xfer-corr-labels-after-attempt.png'), fullPage: false });

    // Mobile
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoCorrection(page);
    await pickApt(page);
    const formBox = await page.locator('form').first().boundingBox();
    note('mobile_390_no_overflow', (formBox?.width ?? 999) <= 390 + 1, formBox);
    await page.screenshot({ path: path.join(OUT, 'xfer-corr-labels-390.png'), fullPage: false });

    // EN / BG labels
    for (const loc of ['EN', 'BG']) {
      await page.setViewportSize({ width: 1440, height: 1100 });
      await setLocale(page, loc);
      await gotoCorrection(page);
      await pickApt(page);
      const labels = (await page.locator('form label').allTextContents())
        .map((s) => s.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      if (loc === 'EN') {
        note(
          'en_labels',
          labels.some((l) => /Owner type/i.test(l)) &&
            labels.some((l) => /First name/i.test(l)) &&
            labels.some((l) => /Ownership share/i.test(l)),
          labels.slice(0, 18)
        );
      } else {
        note(
          'bg_labels',
          labels.some((l) => /Вид собственик/i.test(l)) &&
            labels.some((l) => /Име/i.test(l)) &&
            labels.some((l) => /Дял/i.test(l)),
          labels.slice(0, 18)
        );
      }
      await page.screenshot({
        path: path.join(OUT, `xfer-corr-labels-${loc.toLowerCase()}.png`),
        fullPage: false,
      });
    }

    // Keyboard: Tab reaches share field
    await setLocale(page, 'RU');
    await gotoCorrection(page);
    await pickApt(page);
    await page.locator('#xfer-owner-0-first').focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    const active = await page.evaluate(() => document.activeElement?.id || '');
    note('keyboard_reaches_name_fields', /xfer-owner-0-/.test(active), active);

    const failed = results.filter((r) => !r.ok);
    fs.writeFileSync(
      path.join(OUT, 'xfer-corr-labels-verify.json'),
      JSON.stringify({ sha, results, failed: failed.length }, null, 2)
    );
    console.log(JSON.stringify({ sha, failed: failed.length, total: results.length }, null, 2));
    if (failed.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
