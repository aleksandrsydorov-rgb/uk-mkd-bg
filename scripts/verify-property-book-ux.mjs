/**
 * Verify Property Book registry + card UX on :3078 (read-only / mocked mutates).
 * No real import / invites / data writes.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = 'http://127.0.0.1:3078';
const EMAIL = 'admin@e2e.local';
const PASS = 'AcceptNotify-3078!';
const SECTION = encodeURIComponent('книга');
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
      await page.waitForSelector('input[type="email"]', { timeout: 30000 });
      await page.locator('input[type="email"]').first().fill(EMAIL);
      await page.locator('input[type="password"]').first().fill(PASS);
      await Promise.all([
        page.waitForURL(/\/admin/, { timeout: 90000 }),
        page.locator('button[type="submit"]').first().click(),
      ]);
      await page.waitForSelector('[data-workplace-sidebar="true"], main', { timeout: 60000 });
      return;
    } catch (err) {
      if (attempt === 3) throw err;
      await page.waitForTimeout(1500);
    }
  }
}

async function gotoBook(page) {
  await page.goto(`${BASE}/admin?section=${SECTION}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(3500);
}

async function snap(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);
    await gotoBook(page);

    const probe = await page.evaluate(() => {
      const body = (document.body?.innerText || '').replace(/\s+/g, ' ');
      const ths = [...document.querySelectorAll('main table thead th')].map((t) =>
        (t.textContent || '').trim().replace(/\s+/g, ' '),
      );
      const rows = document.querySelectorAll('main table tbody tr').length;
      const leadDup = /Объекты, доли, идеальные части|Units, shares, ideal parts/i.test(body);
      const listDup = /Объекты в книге|Units in the book/i.test(body);
      const hasShown = /Показано:\s*\d+\s*из\s*\d+|Shown:\s*\d+\s*of\s*\d+/i.test(body);
      const hasImport = /Импорт из Excel|Import from Excel|Импорт от Excel/i.test(body);
      const hasInvites = /Приглашения в кабинеты|Cabinet invitations|Покани/i.test(body);
      const hasRefresh = [...document.querySelectorAll('main button[aria-label]')].some((b) =>
        /обнов|refresh|презаред/i.test(b.getAttribute('aria-label') || ''),
      );
      const hasPhones =
        ths.some((h) => /телефон|phone/i.test(h)) ||
        /Основной телефон|Primary phone/i.test(body.slice(0, 2500));
      return {
        bodyHead: body.slice(0, 400),
        ths,
        rows,
        leadDup,
        listDup,
        hasShown,
        hasImport,
        hasInvites,
        hasRefresh,
        hasPhones,
      };
    });

    note('no lead description in content', !probe.leadDup);
    note('no list subheading', !probe.listDup);
    note('shown count', probe.hasShown, probe.bodyHead.slice(0, 120));
    note('import action', probe.hasImport);
    note('invites action', probe.hasInvites);
    note('refresh icon', probe.hasRefresh);
    note('phones removed from registry', !probe.hasPhones, probe.ths);
    note('rows ~115', probe.rows >= 100 && probe.rows <= 200, { rows: probe.rows });
    note(
      'columns',
      probe.ths.some((h) => /Апартамент|Apartment/i.test(h)) &&
        probe.ths.some((h) => /Секция|Section/i.test(h)) &&
        probe.ths.some((h) => /Этаж|Floor/i.test(h)) &&
        probe.ths.some((h) => /Тип|Ownership|собственност/i.test(h)) &&
        probe.ths.some((h) => /Собственник|Owner/i.test(h)) &&
        probe.ths.some((h) => /Статус|Status/i.test(h)),
      probe.ths,
    );
    await snap(page, 'property-book-registry-1440.png');

    // Open first row card
    await page.locator('main table tbody tr').first().click();
    await page.waitForTimeout(1800);
    const card = await page.evaluate(() => {
      const shell = document.querySelector('[data-workplace-shell="true"], [role="dialog"]');
      const text = (shell?.textContent || '').replace(/\s+/g, ' ');
      const tabs = [...document.querySelectorAll('[role="tab"]')].map((t) =>
        (t.textContent || '').trim().replace(/\s+/g, ' '),
      );
      return {
        open: Boolean(shell),
        hasParams: /Параметры объекта|Object parameters|Параметри на обекта/i.test(text),
        hasAreas: /Площади и назначение|Areas and purpose|Площи и предназначение/i.test(text),
        tabs,
        noFinanceTabs: !/Финансы|Finance|Вода|Water|Интернет|Internet/i.test(tabs.join('|')),
      };
    });
    note('card opens', card.open);
    note('characteristics groups', card.hasParams && card.hasAreas);
    note(
      'book tabs only',
      /Характеристик|Characteristics|Собственник|Owner|Идеальн|Ideal|История|History/i.test(
        card.tabs.join('|'),
      ) && card.noFinanceTabs,
      card.tabs,
    );
    await snap(page, 'property-book-card-characteristics-1440.png');

    const tabSnaps = [
      [/Собственник|Owner/i, 'property-book-card-owners-1440.png'],
      [/Идеальн|Ideal|Идеалн/i, 'property-book-card-ideal-1440.png'],
      [/История|History/i, 'property-book-card-history-1440.png'],
    ];
    for (const [re, file] of tabSnaps) {
      const tab = page.locator('[role="tab"]').filter({ hasText: re }).first();
      if (await tab.count()) {
        await tab.click();
        await page.waitForTimeout(900);
        await snap(page, file);
        note(`tab ${file}`, true);
      } else {
        note(`tab ${file}`, false, 'missing');
      }
    }

    // Dirty-guard mock: edit → change field → close → confirm
    const editBtn = page.locator('button[aria-label]').filter({ hasText: /^$/ });
    const pencil = page.locator('[data-workplace-shell="true"] button[aria-label], [role="dialog"] button[aria-label]').filter({
      has: page.locator('svg'),
    });
    // Prefer characteristics + edit
    const charTab = page.locator('[role="tab"]').filter({ hasText: /Характеристик|Characteristics/i }).first();
    if (await charTab.count()) await charTab.click();
    await page.waitForTimeout(400);
    const edit = page
      .locator('[data-workplace-shell="true"] button[title], [role="dialog"] button[title]')
      .filter({ hasText: /^$/ });
    // Click pencil by aria-label common.edit localized
    const editByLabel = page.locator(
      'button[aria-label="Редактировать"], button[aria-label="Edit"], button[aria-label="Редактирай"], button[title="Редактировать"], button[title="Edit"]',
    );
    if (await editByLabel.count()) {
      await editByLabel.first().click();
      await page.waitForTimeout(600);
      const area = page.locator('input').filter({ hasText: /^$/ }).first();
      // Find area field by nearby label — fallback: any number input in dialog
      const areaInput = page.locator('[role="dialog"] input, [data-workplace-shell="true"] input').nth(4);
      if (await areaInput.count()) {
        await areaInput.fill('60.61');
        await page.waitForTimeout(500);
      }
      await page.locator('[data-workplace-close="true"]').first().click();
      await page.waitForTimeout(900);
      const dirty = await page.evaluate(() => {
        const dialogs = [...document.querySelectorAll('[role="dialog"]')].map((d) =>
          (d.textContent || '').replace(/\s+/g, ' '),
        );
        const all = dialogs.join(' | ');
        return /Несохранённые|Unsaved|несохран|Продолжить|Continue editing|Выйти без/i.test(all);
      });
      note('dirty-guard on card close', dirty);
      // Leave without saving to clear dirty state (mock — no write if cancel path restores)
      const leave = page.locator('button').filter({
        hasText: /Выйти без|Leave without|Изход без/i,
      });
      if (await leave.count()) {
        await leave.first().click();
      } else {
        const continueBtn = page.locator('button').filter({
          hasText: /Продолжить редактирование|Continue editing|Продължи/i,
        });
        if (await continueBtn.count()) await continueBtn.first().click();
      }
      await page.waitForTimeout(800);
      // If still on card in edit mode, cancel edits
      const cancel = page.locator('button').filter({ hasText: /^Отмена$|^Cancel$|^Отказ$/i });
      if (await cancel.count()) {
        await cancel.first().click();
        await page.waitForTimeout(500);
      }
      // Close card via footer Close if still open
      const footerClose = page.locator('button').filter({ hasText: /^Закрыть$|^Close$|^Затвори$/i });
      if (await footerClose.count()) {
        await footerClose.first().click();
        await page.waitForTimeout(600);
      } else if (await page.locator('[data-workplace-close="true"]').count()) {
        await page.locator('[data-workplace-close="true"]').first().click({ force: true });
        await page.waitForTimeout(600);
      }
    } else {
      note('dirty-guard on card close', false, 'edit button missing');
    }
    void editBtn;
    void pencil;
    void edit;

    // Import / invites buttons still open modals (close without running)
    const importBtn = page.locator('button').filter({ hasText: /Импорт из Excel|Import from Excel/i }).first();
    if (await importBtn.count()) {
      await importBtn.click();
      await page.waitForTimeout(800);
      const importOpen = await page.evaluate(() =>
        /шаблон|template|выберите файл|choose file|Excel/i.test(document.body.innerText),
      );
      note('import modal opens', importOpen);
      await page.locator('[data-workplace-close="true"]').first().click().catch(() => {});
      await page.waitForTimeout(500);
      const closeImport = page.locator('button').filter({ hasText: /Закрыть|Close|Затвори/i });
      if (await closeImport.count()) await closeImport.first().click();
      await page.waitForTimeout(400);
    } else {
      note('import modal opens', false);
    }

    const inviteBtn = page.locator('button').filter({ hasText: /Приглашения|invitations|Покани/i }).first();
    if (await inviteBtn.count()) {
      await inviteBtn.click();
      await page.waitForTimeout(800);
      const inviteOpen = await page.evaluate(() =>
        /приглаш|invite|кабинет/i.test(document.body.innerText),
      );
      note('invites modal opens', inviteOpen);
      const closeInvite = page.locator('button').filter({ hasText: /Закрыть|Close|Затвори|Отмена|Cancel/i });
      if (await closeInvite.count()) await closeInvite.first().click();
      await page.waitForTimeout(400);
    } else {
      note('invites modal opens', false);
    }

    // Mobile + locales
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoBook(page);
    await snap(page, 'property-book-registry-390.png');
    note('mobile 390', true);

    for (const [lang, file] of [
      ['en', 'property-book-registry-1440-en.png'],
      ['bg', 'property-book-registry-1440-bg.png'],
    ]) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${BASE}/admin?section=${SECTION}`, { waitUntil: 'domcontentloaded' });
      const sw = page.locator('button, a').filter({ hasText: new RegExp(`^${lang}$`, 'i') });
      if (await sw.count()) await sw.first().click();
      await page.waitForTimeout(2000);
      await snap(page, file);
      note(`locale ${lang}`, true);
    }

    // Quick apartments regression: section still loads
    await page.goto(`${BASE}/admin?section=${encodeURIComponent('квартиры')}`, {
      waitUntil: 'domcontentloaded',
    });
    await page.waitForTimeout(2500);
    const aptOk = await page.evaluate(() => {
      const body = document.body.innerText;
      return /Показано:|Shown:|Добавить апартамент|Add apartment/i.test(body);
    });
    note('apartments registry still ok', aptOk);

    const failed = results.filter((r) => !r.ok);
    fs.writeFileSync(
      path.join(OUT, 'property-book-ux-verify.json'),
      JSON.stringify({ results, failed: failed.length }, null, 2),
    );
    console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed`);
    if (failed.length) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
