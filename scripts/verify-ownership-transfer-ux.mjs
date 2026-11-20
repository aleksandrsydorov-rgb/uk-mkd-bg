/**
 * Ownership Transfer UX redesign accept on :3078 — workplace panel layout,
 * create wizard steps, three secondary actions, RU/BG/EN + mobile 390.
 * Read-only / UI only. No real transfers, approvals, invites, or emails.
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
      await page.waitForTimeout(800);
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

async function setLang(page, code) {
  const btn = page.locator('button').filter({ hasText: new RegExp(`^${code}$`, 'i') }).first();
  await btn.click();
  await page.waitForTimeout(700);
}

async function gotoTransfers(page) {
  await page.goto(`${BASE}/admin?section=${SECTION}`, {
    waitUntil: 'domcontentloaded',
    timeout: 60000,
  });
  await page.waitForTimeout(2800);
}

async function snap(page, name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

async function dismissOverlays(page) {
  for (let i = 0; i < 6; i++) {
    const modal = page.locator('[data-admin-modal-overlay="true"]');
    if (await modal.count()) {
      // Dirty-guard confirm: choose discard/close, never cancel (cancel leaves shell open).
      const discard = modal.getByRole('button', { name: /^(Закрыть|Close|Затвори)$/i }).first();
      if (await discard.count()) {
        await discard.click({ force: true });
        await page.waitForTimeout(450);
        continue;
      }
      const any = modal.locator('button').first();
      if (await any.count()) {
        await any.click({ force: true });
        await page.waitForTimeout(450);
        continue;
      }
    }
    const shellClose = page.locator('[data-workplace-close="true"]').first();
    if (await shellClose.count()) {
      await shellClose.click({ force: true });
      await page.waitForTimeout(500);
      continue;
    }
    const shellOpen =
      (await page.locator('[data-workplace-shell="true"], [role="dialog"]').count()) > 0;
    if (!shellOpen && (await modal.count()) === 0) break;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(350);
  }
}

async function main() {
  const sha = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    await login(page);
    await setLang(page, 'RU');
    await gotoTransfers(page);

    const mainText = await page.evaluate(() => {
      const work = document.querySelector('[data-workplace-work-area="true"]') || document.querySelector('main');
      return (work?.textContent || '').replace(/\s+/g, ' ').trim();
    });

    note(
      'single_panel_no_process_strip',
      !/Какой тип операции|Which operation|Кой тип операция/.test(mainText) &&
        /Заявки|Requests|Заявки/.test(mainText),
      mainText.slice(0, 280),
    );
    note(
      'has_create_cta',
      /Создать заявку|Create request|Създай заявка/.test(mainText),
    );
    note(
      'has_three_secondary',
      /Исправить данные в Книге|Correct Book data|Поправи данни в Книгата/.test(mainText) &&
        /Исправить утверждённую передачу|Correct approved transfer|Поправи одобрено прехвърляне/.test(
          mainText,
        ) &&
        /Запросить заверенную выписку|Request certified extract|Заяви заверено извлечение/.test(
          mainText,
        ),
    );
    note(
      'metrics_present',
      /Всего|Total|Общо/.test(mainText) &&
        /Ожидают|Pending|Чакащи/.test(mainText) &&
        /Утверждены|Approved|Одобрени/.test(mainText),
    );
    note(
      'stage3_collapsed_not_full_screen',
      /Долг|наследован|наслед|Debt|Inheritance|представител/i.test(mainText),
    );
    note(
      'no_four_instruction_cards_above_list',
      !/Пройдите четыре коротких шага|Follow four short steps|Четири кратки стъпки/.test(mainText),
    );

    await snap(page, 'xfer-ux-main-empty-ru.png');

    // Create wizard — 4 steps
    const createBtn = page.getByRole('button', { name: /Создать заявку|Create request|Създай заявка/i }).first();
    await createBtn.click();
    await page.waitForTimeout(900);
    note(
      'create_shell_open',
      (await page.locator('[role="dialog"], [data-workplace-shell="true"]').count()) > 0,
    );
    await snap(page, 'xfer-ux-create-step0-ru.png');

    // advance to step 1 if property available
    const propSelect = page.locator('[role="dialog"] select, [data-workplace-shell="true"] select').first();
    if (await propSelect.count()) {
      const options = await propSelect.locator('option').all();
      if (options.length > 1) {
        const val = await options[1].getAttribute('value');
        if (val) {
          await propSelect.selectOption(val);
          await page.waitForTimeout(800);
        }
      }
    }
    const nextBtn = page
      .locator('[role="dialog"], [data-workplace-shell="true"]')
      .getByRole('button', { name: /Далее|Next|Напред|Следващ/i })
      .first();
    if (await nextBtn.count()) {
      await nextBtn.click();
      await page.waitForTimeout(700);
      await snap(page, 'xfer-ux-create-step1-ru.png');
      if (await nextBtn.count()) {
        await nextBtn.click();
        await page.waitForTimeout(700);
        await snap(page, 'xfer-ux-create-step2-ru.png');
        if (await nextBtn.count()) {
          await nextBtn.click();
          await page.waitForTimeout(700);
          await snap(page, 'xfer-ux-create-step3-ru.png');
        }
      }
    }

    // Close create without submitting (dirty-guard confirm may appear)
    await dismissOverlays(page);
    // Hard reset to list if a shell still blocks the panel
    if ((await page.locator('[data-workplace-shell="true"], [data-admin-modal-overlay="true"]').count()) > 0) {
      await gotoTransfers(page);
    }

    // Secondary actions
    for (const [label, file] of [
      [/Исправить данные в Книге|Correct Book data|Поправи данни в Книгата/i, 'xfer-ux-book-correction-ru.png'],
      [
        /Исправить утверждённую передачу|Correct approved transfer|Поправи одобрено прехвърляне/i,
        'xfer-ux-linked-correction-ru.png',
      ],
      [
        /Запросить заверенную выписку|Request certified extract|Заяви заверено извлечение/i,
        'xfer-ux-certified-ru.png',
      ],
    ]) {
      const btn = page.getByRole('button', { name: label }).first();
      await btn.click();
      await page.waitForTimeout(900);
      note(
        `secondary_open_${file}`,
        (await page.locator('[role="dialog"], [data-workplace-shell="true"]').count()) > 0,
      );
      await snap(page, file);
      await dismissOverlays(page);
    }

    // BG / EN locales
    for (const [code, file, createRe] of [
      ['BG', 'xfer-ux-main-bg.png', /Създай заявка/i],
      ['EN', 'xfer-ux-main-en.png', /Create request/i],
    ]) {
      await setLang(page, code);
      await gotoTransfers(page);
      const text = await page.evaluate(() => {
        const work =
          document.querySelector('[data-workplace-work-area="true"]') || document.querySelector('main');
        return (work?.textContent || '').replace(/\s+/g, ' ');
      });
      note(`locale_${code}_create`, createRe.test(text), text.slice(0, 200));
      await snap(page, file);
    }

    await setLang(page, 'RU');
    await gotoTransfers(page);

    // Mobile 390
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(600);
    const hScroll = await page.evaluate(() => {
      const root = document.documentElement;
      return {
        scrollWidth: root.scrollWidth,
        clientWidth: root.clientWidth,
        overflow: root.scrollWidth > root.clientWidth + 2,
      };
    });
    note('mobile_390_no_hscroll', !hScroll.overflow, hScroll);
    await snap(page, 'xfer-ux-main-mobile-390-ru.png');

    const createMobile = page.getByRole('button', { name: /Создать заявку/i }).first();
    await createMobile.click();
    await page.waitForTimeout(800);
    await snap(page, 'xfer-ux-create-mobile-390-ru.png');
    await dismissOverlays(page);

    const report = {
      sha,
      base: BASE,
      at: new Date().toISOString(),
      results,
      failed: results.filter((r) => !r.ok).map((r) => r.check),
      shots: fs.readdirSync(OUT).filter((f) => f.startsWith('xfer-ux-')),
    };
    fs.writeFileSync(path.join(OUT, 'xfer-ux-report.json'), JSON.stringify(report, null, 2));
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
