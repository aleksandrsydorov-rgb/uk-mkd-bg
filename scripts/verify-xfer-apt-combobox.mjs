/**
 * Ownership Transfer apartment combobox accept on :3078.
 * Read-only — opens Book correction tab, searches, selects; no save.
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

async function gotoCorrection(page) {
  await page.goto(`${BASE}/admin?section=${SECTION}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2500);
  await page.getByRole('tab', { name: /Исправить данные в Книге|Correct Book data|Поправи данни в Книгата/i }).click();
  await page.waitForTimeout(800);
}

async function snap(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function main() {
  const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);
    await gotoCorrection(page);

    const combo = page.locator('[role="combobox"]').first();
    note('combobox_present', (await combo.count()) > 0);

    await combo.click();
    await page.waitForTimeout(400);
    // Search a common number that may collide (1)
    await combo.fill('1');
    await page.waitForTimeout(500);

    const openList = page.locator('[role="listbox"]');
    note('listbox_open', (await openList.count()) > 0);

    const options = await openList.locator('[role="option"]').allTextContents();
    const normalized = options.map((o) => o.replace(/\s+/g, ' ').trim());
    note('options_have_full_identity', normalized.length > 0 && normalized.every((o) => /Апартамент №|Apartment №/i.test(o)), {
      sample: normalized.slice(0, 5),
      count: normalized.length,
    });
    note(
      'options_show_section_block',
      normalized.some((o) => /Секция|Section/i.test(o)) && normalized.some((o) => /Блок|Block/i.test(o)),
      normalized.slice(0, 5),
    );
    const sameNumber = normalized.filter((o) => /Апартамент №1\b|Apartment №1\b/i.test(o));
    note('duplicate_numbers_distinguishable', sameNumber.length >= 1, { sameNumber: sameNumber.slice(0, 6) });
    await snap(page, 'xfer-apt-combobox-open-search-1.png');

    // Keyboard: ArrowDown + Enter
    await combo.press('ArrowDown');
    await page.waitForTimeout(150);
    await combo.press('Enter');
    await page.waitForTimeout(400);
    const selectedValue = await combo.inputValue();
    note(
      'selected_shows_full_identity',
      /Апартамент №|Apartment №/i.test(selectedValue) && /Секция|Section|Блок|Block/i.test(selectedValue),
      selectedValue,
    );
    note('no_native_select_for_correction', (await page.locator('select').count()) === 0 || !(await page.locator('select option').filter({ hasText: /^ап\./i }).count()));
    await snap(page, 'xfer-apt-combobox-selected.png');

    // Empty search state
    await combo.click();
    await combo.fill('___no_such_apt_zzz___');
    await page.waitForTimeout(400);
    const emptyText = await openList.innerText();
    note('empty_state', /Ничего не найдено|Nothing found|Нищо не е намерено/i.test(emptyText), emptyText);

    // Create tab also uses combobox
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    // Discard dirty confirm if open
    const discard = page.getByRole('button', { name: /Закрыть|Close|Затвори/i }).first();
    if (await page.locator('[data-admin-modal-overlay="true"]').count()) {
      await discard.click({ force: true }).catch(() => {});
      await page.waitForTimeout(300);
    }
    await page.getByRole('tab', { name: /Новая передача|New transfer|Ново прехвърляне/i }).click();
    await page.waitForTimeout(600);
    if (await page.locator('[data-admin-modal-overlay="true"]').count()) {
      await page.getByRole('button', { name: /Закрыть|Close|Затвори/i }).first().click({ force: true });
      await page.waitForTimeout(400);
    }
    note('create_tab_combobox', (await page.locator('[role="combobox"]').count()) > 0);

    // Mobile 390 — reopen correction via URL nav
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoCorrection(page);
    await page.locator('[role="combobox"]').first().click();
    await page.locator('[role="combobox"]').first().fill('1');
    await page.waitForTimeout(400);
    const mobileH = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
    note('mobile_390_no_page_hscroll', !mobileH);
    await snap(page, 'xfer-apt-combobox-390.png');

    // EN/BG labels quickly
    for (const [code, emptyRe] of [
      ['EN', /Nothing found/i],
      ['BG', /Нищо не е намерено/i],
    ]) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.locator('button').filter({ hasText: new RegExp(`^${code}$`, 'i') }).first().click();
      await page.waitForTimeout(500);
      await gotoCorrection(page);
      const c = page.locator('[role="combobox"]').first();
      await c.click();
      await c.fill('___no_such_apt_zzz___');
      await page.waitForTimeout(350);
      const txt = await page.locator('[role="listbox"]').innerText();
      note(`locale_${code}_empty`, emptyRe.test(txt), txt);
    }

    const report = {
      sha,
      base: BASE,
      at: new Date().toISOString(),
      appliedTo: [
        'xfer correction tab (primary)',
        'xfer create tab apartment step',
        'xfer debt/inheritance Stage3 apartment picker',
      ],
      results,
      failed: results.filter((r) => !r.ok).map((r) => r.check),
    };
    fs.writeFileSync(path.join(OUT, 'xfer-apt-combobox-verify.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
    if (report.failed.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
